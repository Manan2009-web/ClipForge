import { randomUUID } from "crypto";
import { getFirestoreDb } from "./firebase.js";
import { isFirebaseConfigured } from "./env.js";
import { logger } from "./logger.js";
import type { ProcessJobPayload } from "../jobs/pipeline.js";

const QUEUE_COLLECTION = "job_queue";
const STALE_LOCK_MS = 30 * 60 * 1000;

interface QueueDoc {
  id: string;
  type: "process-job";
  status: "queued" | "active" | "completed" | "failed";
  payload: ProcessJobPayload;
  attempts: number;
  run_after: number;
  locked_until: number | null;
  worker_id: string | null;
  error: string | null;
  created_at: string;
  updated_at: string;
}

let running = false;
let activeCount = 0;
const MAX_CONCURRENCY = 2;
let unsubscribeListener: (() => void) | null = null;
let pollTimer: NodeJS.Timeout | null = null;
let channelPollTimer: NodeJS.Timeout | null = null;
let publishPollTimer: NodeJS.Timeout | null = null;

const workerInstanceId = `worker-${randomUUID().slice(0, 8)}`;

export function isQueueAvailable(): boolean {
  return isFirebaseConfigured();
}

/**
 * Enqueues a clipping job into Firestore's persistent job_queue collection.
 */
export async function enqueueProcessJob(payload: ProcessJobPayload): Promise<string> {
  const db = getFirestoreDb();
  const id = randomUUID();
  const nowIso = new Date().toISOString();

  const doc: QueueDoc = {
    id,
    type: "process-job",
    status: "queued",
    payload,
    attempts: 0,
    run_after: Date.now(),
    locked_until: null,
    worker_id: null,
    error: null,
    created_at: nowIso,
    updated_at: nowIso,
  };

  await db.collection(QUEUE_COLLECTION).doc(id).set(doc);
  return id;
}

async function claimNextJob(): Promise<QueueDoc | null> {
  const db = getFirestoreDb();
  const now = Date.now();

  const snap = await db
    .collection(QUEUE_COLLECTION)
    .where("status", "==", "queued")
    .where("run_after", "<=", now)
    .limit(5)
    .get();

  for (const docSnap of snap.docs) {
    try {
      const claimed = await db.runTransaction(async (tx) => {
        const fresh = await tx.get(docSnap.ref);
        if (!fresh.exists) return null;
        const data = fresh.data() as QueueDoc;
        if (data.status !== "queued") return null;

        const next: QueueDoc = {
          ...data,
          status: "active",
          attempts: (data.attempts ?? 0) + 1,
          locked_until: Date.now() + STALE_LOCK_MS,
          worker_id: workerInstanceId,
          updated_at: new Date().toISOString(),
        };
        tx.update(docSnap.ref, {
          status: next.status,
          attempts: next.attempts,
          locked_until: next.locked_until,
          worker_id: next.worker_id,
          updated_at: next.updated_at,
        });
        return next;
      });
      if (claimed) return claimed;
    } catch {
      // Another worker won the transaction; check next candidate
    }
  }

  return null;
}

async function recoverStaleLocks(): Promise<void> {
  const db = getFirestoreDb();
  const now = Date.now();
  const snap = await db
    .collection(QUEUE_COLLECTION)
    .where("status", "==", "active")
    .limit(20)
    .get();

  for (const docSnap of snap.docs) {
    const data = docSnap.data() as QueueDoc;
    if (data.locked_until && data.locked_until < now) {
      await docSnap.ref.update({
        status: data.attempts >= 2 ? "failed" : "queued",
        locked_until: null,
        worker_id: null,
        error: data.attempts >= 2 ? "Worker lease expired twice" : null,
        updated_at: new Date().toISOString(),
      });
    }
  }
}

async function acquirePeriodicLease(leaseName: string, intervalMs: number): Promise<boolean> {
  const db = getFirestoreDb();
  const ref = db.collection(QUEUE_COLLECTION).doc(`_lease_${leaseName}`);
  const now = Date.now();

  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const data = snap.exists ? (snap.data() as { next_run_at?: number }) : null;
    if (data?.next_run_at && data.next_run_at > now) {
      return false;
    }
    tx.set(ref, {
      id: `_lease_${leaseName}`,
      type: "lease",
      status: "completed",
      next_run_at: now + intervalMs - 5_000,
      holder: workerInstanceId,
      updated_at: new Date().toISOString(),
    });
    return true;
  });
}

export async function startFirestoreQueueWorker(handlers: {
  processJob: (payload: ProcessJobPayload) => Promise<void>;
  pollChannels: () => Promise<void>;
  publishScheduled: () => Promise<void>;
}): Promise<boolean> {
  if (!isFirebaseConfigured()) {
    logger.warn("Firestore queue worker skipped: Firebase credentials not configured yet.");
    return false;
  }

  if (running) return true;
  running = true;

  const db = getFirestoreDb();

  const drain = async () => {
    if (!running || activeCount >= MAX_CONCURRENCY) return;
    while (running && activeCount < MAX_CONCURRENCY) {
      let claimed: QueueDoc | null = null;
      try {
        claimed = await claimNextJob();
      } catch (err) {
        logger.warn({ err }, "Failed to poll Firestore job_queue");
        break;
      }
      if (!claimed) break;

      activeCount += 1;
      void (async (jobDoc: QueueDoc) => {
        try {
          await handlers.processJob(jobDoc.payload);
          await db.collection(QUEUE_COLLECTION).doc(jobDoc.id).update({
            status: "completed",
            locked_until: null,
            updated_at: new Date().toISOString(),
          });
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          await db
            .collection(QUEUE_COLLECTION)
            .doc(jobDoc.id)
            .update({
              status: "failed",
              locked_until: null,
              error: msg.slice(0, 500),
              updated_at: new Date().toISOString(),
            })
            .catch(() => undefined);
        } finally {
          activeCount -= 1;
          void drain();
        }
      })(claimed);
    }
  };

  // Real-time Firestore snapshot listener triggers instant pickup on new jobs
  unsubscribeListener = db
    .collection(QUEUE_COLLECTION)
    .where("status", "==", "queued")
    .limit(5)
    .onSnapshot(
      (snap) => {
        if (!snap.empty) {
          void drain();
        }
      },
      (err) => {
        logger.warn({ err }, "Firestore job_queue snapshot listener error; falling back to timer");
      },
    );

  // Fallback poll & stale-lock recovery every 20s
  pollTimer = setInterval(() => {
    void recoverStaleLocks().then(() => drain()).catch(() => undefined);
  }, 20_000);
  pollTimer.unref();

  // Channel automation poller (15 minutes)
  const CHANNEL_INTERVAL_MS = 15 * 60 * 1000;
  channelPollTimer = setInterval(() => {
    void (async () => {
      if (await acquirePeriodicLease("poll_channels", CHANNEL_INTERVAL_MS)) {
        await handlers.pollChannels();
      }
    })().catch((err) => logger.warn({ err }, "Channel automation periodic run failed"));
  }, CHANNEL_INTERVAL_MS);
  channelPollTimer.unref();

  // Scheduled publish poller (60 seconds)
  const PUBLISH_INTERVAL_MS = 60 * 1000;
  publishPollTimer = setInterval(() => {
    void (async () => {
      if (await acquirePeriodicLease("publish_scheduled", PUBLISH_INTERVAL_MS)) {
        await handlers.publishScheduled();
      }
    })().catch((err) => logger.warn({ err }, "Scheduled publish periodic run failed"));
  }, PUBLISH_INTERVAL_MS);
  publishPollTimer.unref();

  // Drain any jobs queued while offline
  await recoverStaleLocks().catch(() => undefined);
  void drain();

  logger.info({ workerInstanceId }, "Firestore queue worker active (onSnapshot + periodic schedulers)");
  return true;
}

export function stopFirestoreQueueWorker(): void {
  running = false;
  if (unsubscribeListener) {
    unsubscribeListener();
    unsubscribeListener = null;
  }
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
  if (channelPollTimer) {
    clearInterval(channelPollTimer);
    channelPollTimer = null;
  }
  if (publishPollTimer) {
    clearInterval(publishPollTimer);
    publishPollTimer = null;
  }
}
