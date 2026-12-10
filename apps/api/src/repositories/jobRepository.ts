import { randomUUID } from "crypto";
import { getFirestoreDb } from "../lib/firebase.js";
import type { JobDoc } from "../types/database.js";
import type { JobSettings, VideoMetadata } from "../schemas/job.js";

export type JobRow = JobDoc;

const JOBS = "jobs";
const CLIPS = "clips";

export async function createJobRow(params: {
  userId: string;
  sourceUrl: string;
  sourceMeta: VideoMetadata;
  settings: JobSettings;
  rightsConfirmed: boolean;
}): Promise<JobRow> {
  const db = getFirestoreDb();
  const id = randomUUID();
  const nowIso = new Date().toISOString();

  const doc: JobDoc = {
    id,
    user_id: params.userId,
    status: "pending",
    stage: "queued",
    progress: 0,
    source_url: params.sourceUrl,
    source_meta: params.sourceMeta as unknown as Record<string, unknown>,
    settings: params.settings as unknown as Record<string, unknown>,
    rights_confirmed: params.rightsConfirmed,
    error: null,
    created_at: nowIso,
    updated_at: nowIso,
  };

  await db.collection(JOBS).doc(id).set(doc);
  return doc;
}

export async function updateJobProgress(
  jobId: string,
  patch: Partial<Pick<JobDoc, "status" | "stage" | "progress" | "source_meta" | "settings" | "error">>,
): Promise<void> {
  const db = getFirestoreDb();
  await db
    .collection(JOBS)
    .doc(jobId)
    .update({
      ...patch,
      updated_at: new Date().toISOString(),
    });
}

export async function getJobByIdForUser(jobId: string, userId: string): Promise<JobRow | null> {
  const db = getFirestoreDb();
  const snap = await db.collection(JOBS).doc(jobId).get();
  if (!snap.exists) return null;
  const data = snap.data() as JobDoc;
  if (data.user_id !== userId) return null;
  return data;
}

export async function getJobById(jobId: string): Promise<JobRow | null> {
  const db = getFirestoreDb();
  const snap = await db.collection(JOBS).doc(jobId).get();
  return snap.exists ? (snap.data() as JobDoc) : null;
}

export interface ListJobsFilter {
  userId: string;
  search?: string;
  status?: "pending" | "processing" | "done" | "failed";
  from?: string;
  to?: string;
  limit?: number;
  offset?: number;
}

export async function listJobsForUser(filter: ListJobsFilter): Promise<{
  jobs: Array<JobRow & { clip_count: number }>;
  total: number;
}> {
  const db = getFirestoreDb();
  const limit = Math.min(Math.max(filter.limit ?? 25, 1), 100);
  const offset = Math.max(filter.offset ?? 0, 0);

  let query = db
    .collection(JOBS)
    .where("user_id", "==", filter.userId)
    .orderBy("created_at", "desc");

  if (filter.status) {
    query = db
      .collection(JOBS)
      .where("user_id", "==", filter.userId)
      .where("status", "==", filter.status)
      .orderBy("created_at", "desc");
  }

  const snap = await query.limit(250).get();
  let rows = snap.docs.map((d) => d.data() as JobDoc);

  if (filter.from) {
    rows = rows.filter((r) => r.created_at >= filter.from!);
  }
  if (filter.to) {
    rows = rows.filter((r) => r.created_at <= filter.to!);
  }
  if (filter.search) {
    const q = filter.search.trim().toLowerCase();
    if (q) {
      rows = rows.filter((r) => {
        const title = String((r.source_meta?.["title"] as string | undefined) ?? "").toLowerCase();
        return title.includes(q) || r.source_url.toLowerCase().includes(q);
      });
    }
  }

  const total = rows.length;
  const paged = rows.slice(offset, offset + limit);

  if (paged.length === 0) {
    return { jobs: [], total };
  }

  // Count non-deleted clips per job cleanly
  const countMap = new Map<string, number>();
  const jobIds = paged.map((j) => j.id);
  for (let i = 0; i < jobIds.length; i += 10) {
    const chunk = jobIds.slice(i, i + 10);
    const clipsSnap = await db
      .collection(CLIPS)
      .where("job_id", "in", chunk)
      .where("user_id", "==", filter.userId)
      .get();

    for (const c of clipsSnap.docs) {
      const data = c.data() as { job_id: string; status: string };
      if (data.status !== "deleted") {
        countMap.set(data.job_id, (countMap.get(data.job_id) ?? 0) + 1);
      }
    }
  }

  return {
    jobs: paged.map((job) => ({
      ...job,
      clip_count: countMap.get(job.id) ?? 0,
    })),
    total,
  };
}

export async function deleteJobForUser(jobId: string, userId: string): Promise<void> {
  const db = getFirestoreDb();
  const batch = db.batch();

  const clipsSnap = await db
    .collection(CLIPS)
    .where("job_id", "==", jobId)
    .where("user_id", "==", userId)
    .get();

  for (const clipDoc of clipsSnap.docs) {
    batch.delete(clipDoc.ref);
  }
  batch.delete(db.collection(JOBS).doc(jobId));

  await batch.commit();
}
