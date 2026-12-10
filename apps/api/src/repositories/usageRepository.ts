import { FieldValue } from "firebase-admin/firestore";
import { getFirestoreDb } from "../lib/firebase.js";
import type { UsageCounterDoc } from "../types/database.js";

const USAGE_COUNTERS = "usage_counters";

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

export async function getDailyUsage(userId: string): Promise<{
  date: string;
  jobsCreated: number;
  clipsExported: number;
}> {
  const db = getFirestoreDb();
  const date = todayIsoDate();
  const docId = `${userId}_${date}`;
  const snap = await db.collection(USAGE_COUNTERS).doc(docId).get();
  const data = snap.exists ? (snap.data() as UsageCounterDoc) : null;

  return {
    date,
    jobsCreated: data?.jobs_created ?? 0,
    clipsExported: data?.clips_exported ?? 0,
  };
}

export async function incrementUsageCounter(
  userId: string,
  delta: { jobs?: number; clips?: number },
): Promise<void> {
  const db = getFirestoreDb();
  const date = todayIsoDate();
  const docId = `${userId}_${date}`;
  const ref = db.collection(USAGE_COUNTERS).doc(docId);
  const nowIso = new Date().toISOString();

  await ref.set(
    {
      id: docId,
      user_id: userId,
      date,
      jobs_created: FieldValue.increment(delta.jobs ?? 0),
      clips_exported: FieldValue.increment(delta.clips ?? 0),
      created_at: nowIso,
      updated_at: nowIso,
    },
    { merge: true },
  );
}
