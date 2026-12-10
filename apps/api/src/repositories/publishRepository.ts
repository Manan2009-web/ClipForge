import { randomUUID } from "crypto";
import { getFirestoreDb } from "../lib/firebase.js";
import type { ConnectedAccountDoc, PublishLogDoc } from "../types/database.js";

export type ConnectedAccountRow = ConnectedAccountDoc;
export type PublishLogRow = PublishLogDoc;

const CONNECTED_ACCOUNTS = "connected_accounts";
const PUBLISH_LOGS = "publish_logs";

export async function listConnectedAccountsForUser(userId: string): Promise<
  Array<{
    id: string;
    provider: "youtube" | "instagram";
    channel_id: string;
    channel_name: string;
    expires_at: string | null;
    created_at: string;
    updated_at: string;
  }>
> {
  const db = getFirestoreDb();
  const snap = await db
    .collection(CONNECTED_ACCOUNTS)
    .where("user_id", "==", userId)
    .get();

  return snap.docs
    .map((d) => d.data() as ConnectedAccountDoc)
    .sort((a, b) => a.provider.localeCompare(b.provider))
    .map((a) => ({
      id: a.id,
      provider: a.provider,
      channel_id: a.channel_id,
      channel_name: a.channel_name,
      expires_at: a.expires_at,
      created_at: a.created_at,
      updated_at: a.updated_at,
    }));
}

export async function getConnectedAccountWithTokens(
  userId: string,
  provider: "youtube" | "instagram",
): Promise<ConnectedAccountRow | null> {
  const db = getFirestoreDb();
  const docId = `${userId}_${provider}`;
  const snap = await db.collection(CONNECTED_ACCOUNTS).doc(docId).get();
  return snap.exists ? (snap.data() as ConnectedAccountDoc) : null;
}

export async function upsertConnectedAccount(input: {
  userId: string;
  provider: "youtube" | "instagram";
  channelId: string;
  channelName: string;
  encryptedAccessToken: string;
  encryptedRefreshToken: string | null;
  tokenIv: string;
  tokenTag: string;
  expiresAt: string | null;
}): Promise<void> {
  const db = getFirestoreDb();
  const docId = `${input.userId}_${input.provider}`;
  const ref = db.collection(CONNECTED_ACCOUNTS).doc(docId);
  const existing = await ref.get();
  const nowIso = new Date().toISOString();

  const doc: ConnectedAccountDoc = {
    id: docId,
    user_id: input.userId,
    provider: input.provider,
    channel_id: input.channelId,
    channel_name: input.channelName,
    encrypted_access_token: input.encryptedAccessToken,
    encrypted_refresh_token: input.encryptedRefreshToken,
    token_iv: input.tokenIv,
    token_tag: input.tokenTag,
    expires_at: input.expiresAt,
    created_at: existing.exists
      ? ((existing.data() as ConnectedAccountDoc).created_at ?? nowIso)
      : nowIso,
    updated_at: nowIso,
  };

  await ref.set(doc);
}

export async function deleteConnectedAccount(
  userId: string,
  provider: "youtube" | "instagram",
): Promise<void> {
  const db = getFirestoreDb();
  await db.collection(CONNECTED_ACCOUNTS).doc(`${userId}_${provider}`).delete();
}

export async function createPublishLog(input: {
  userId: string;
  clipId: string;
  provider: "youtube" | "instagram";
  status: PublishLogRow["status"];
  scheduledFor?: string | null;
  privacyStatus?: "public" | "unlisted" | "private";
  ruleId?: string | null;
  metadata?: Record<string, unknown>;
}): Promise<PublishLogRow> {
  const db = getFirestoreDb();
  const id = randomUUID();
  const nowIso = new Date().toISOString();

  const doc: PublishLogDoc = {
    id,
    user_id: input.userId,
    clip_id: input.clipId,
    provider: input.provider,
    platform_id: null,
    platform_url: null,
    status: input.status,
    error: null,
    scheduled_for: input.scheduledFor ?? null,
    privacy_status: input.privacyStatus ?? "public",
    rule_id: input.ruleId ?? null,
    metadata: input.metadata ?? {},
    created_at: nowIso,
    updated_at: nowIso,
  };

  await db.collection(PUBLISH_LOGS).doc(id).set(doc);
  return doc;
}

export async function updatePublishLog(
  id: string,
  patch: Partial<
    Pick<
      PublishLogDoc,
      "platform_id" | "platform_url" | "status" | "error" | "scheduled_for" | "privacy_status" | "metadata"
    >
  >,
): Promise<PublishLogRow> {
  const db = getFirestoreDb();
  const ref = db.collection(PUBLISH_LOGS).doc(id);
  const snap = await ref.get();
  if (!snap.exists) {
    throw new Error("Publish log item not found");
  }
  const existing = snap.data() as PublishLogDoc;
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

export async function getPublishLogForUser(
  id: string,
  userId: string,
): Promise<PublishLogRow | null> {
  const db = getFirestoreDb();
  const snap = await db.collection(PUBLISH_LOGS).doc(id).get();
  if (!snap.exists) return null;
  const data = snap.data() as PublishLogDoc;
  return data.user_id === userId ? data : null;
}

export async function listPublishLogsForUser(userId: string): Promise<PublishLogRow[]> {
  const db = getFirestoreDb();
  const snap = await db
    .collection(PUBLISH_LOGS)
    .where("user_id", "==", userId)
    .orderBy("created_at", "desc")
    .limit(100)
    .get();

  return snap.docs.map((d) => d.data() as PublishLogDoc);
}

export async function deletePublishLogForUser(id: string, userId: string): Promise<void> {
  const existing = await getPublishLogForUser(id, userId);
  if (!existing) return;
  await getFirestoreDb().collection(PUBLISH_LOGS).doc(id).delete();
}

export async function listDueScheduledPublishes(): Promise<PublishLogRow[]> {
  const db = getFirestoreDb();
  const nowIso = new Date().toISOString();
  const snap = await db
    .collection(PUBLISH_LOGS)
    .where("status", "==", "scheduled")
    .where("scheduled_for", "<=", nowIso)
    .limit(20)
    .get();

  return snap.docs.map((d) => d.data() as PublishLogDoc);
}

export async function countPublishedTodayByRule(ruleId: string): Promise<number> {
  const db = getFirestoreDb();
  const startOfDay = new Date();
  startOfDay.setUTCHours(0, 0, 0, 0);

  const snap = await db
    .collection(PUBLISH_LOGS)
    .where("rule_id", "==", ruleId)
    .where("created_at", ">=", startOfDay.toISOString())
    .get();

  const activeStatuses = new Set(["queued", "scheduled", "pending", "published"]);
  return snap.docs.filter((d) => activeStatuses.has((d.data() as PublishLogDoc).status)).length;
}
