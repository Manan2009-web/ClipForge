import { randomUUID } from "crypto";
import { getFirestoreDb } from "../lib/firebase.js";
import type { ClipDoc } from "../types/database.js";

export type ClipRow = ClipDoc;
export type ClipInsert = Omit<ClipDoc, "id" | "created_at" | "updated_at"> & {
  id?: string;
};
export type ClipUpdate = Partial<
  Pick<
    ClipDoc,
    "storage_path" | "thumbnail_path" | "titles" | "chosen_title" | "description" | "hashtags" | "hook" | "status"
  >
>;

const CLIPS = "clips";

export async function insertClipRow(input: ClipInsert): Promise<ClipRow> {
  const db = getFirestoreDb();
  const id = input.id ?? randomUUID();
  const nowIso = new Date().toISOString();

  const doc: ClipDoc = {
    id,
    job_id: input.job_id,
    user_id: input.user_id,
    storage_path: input.storage_path ?? null,
    thumbnail_path: input.thumbnail_path ?? null,
    start_s: input.start_s,
    end_s: input.end_s,
    duration_s: input.duration_s,
    score: input.score,
    reason: input.reason,
    titles: input.titles,
    chosen_title: input.chosen_title ?? null,
    description: input.description,
    hashtags: input.hashtags,
    hook: input.hook,
    status: input.status ?? "ready",
    created_at: nowIso,
    updated_at: nowIso,
  };

  await db.collection(CLIPS).doc(id).set(doc);
  return doc;
}

export async function listClipsForJob(jobId: string, userId: string): Promise<ClipRow[]> {
  const db = getFirestoreDb();
  const snap = await db
    .collection(CLIPS)
    .where("job_id", "==", jobId)
    .where("user_id", "==", userId)
    .orderBy("score", "desc")
    .get();

  return snap.docs
    .map((d) => d.data() as ClipDoc)
    .filter((c) => c.status !== "deleted");
}

export async function getClipByIdForUser(clipId: string, userId: string): Promise<ClipRow | null> {
  const db = getFirestoreDb();
  const snap = await db.collection(CLIPS).doc(clipId).get();
  if (!snap.exists) return null;
  const data = snap.data() as ClipDoc;
  if (data.user_id !== userId || data.status === "deleted") return null;
  return data;
}

export async function updateClipForUser(
  clipId: string,
  userId: string,
  patch: ClipUpdate,
): Promise<ClipRow> {
  const db = getFirestoreDb();
  const ref = db.collection(CLIPS).doc(clipId);
  const existing = await getClipByIdForUser(clipId, userId);
  if (!existing) {
    throw new Error("Clip not found");
  }

  const updatedAt = new Date().toISOString();
  await ref.update({
    ...patch,
    updated_at: updatedAt,
  });

  return {
    ...existing,
    ...patch,
    updated_at: updatedAt,
  };
}

export async function deleteClipForUser(clipId: string, userId: string): Promise<void> {
  const db = getFirestoreDb();
  const existing = await getClipByIdForUser(clipId, userId);
  if (!existing) return;
  await db.collection(CLIPS).doc(clipId).delete();
}
