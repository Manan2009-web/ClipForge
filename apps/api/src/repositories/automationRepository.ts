import { randomUUID } from "crypto";
import { getFirestoreDb } from "../lib/firebase.js";
import type { AutomationRuleDoc } from "../types/database.js";

export type AutomationRuleRow = AutomationRuleDoc;

const AUTOMATION_RULES = "automation_rules";

export async function listAutomationRulesForUser(userId: string): Promise<AutomationRuleRow[]> {
  const db = getFirestoreDb();
  const snap = await db
    .collection(AUTOMATION_RULES)
    .where("user_id", "==", userId)
    .orderBy("created_at", "desc")
    .get();

  return snap.docs.map((d) => d.data() as AutomationRuleDoc);
}

export async function getAutomationRuleForUser(
  ruleId: string,
  userId: string,
): Promise<AutomationRuleRow | null> {
  const db = getFirestoreDb();
  const snap = await db.collection(AUTOMATION_RULES).doc(ruleId).get();
  if (!snap.exists) return null;
  const data = snap.data() as AutomationRuleDoc;
  return data.user_id === userId ? data : null;
}

export async function getAutomationRuleById(ruleId: string): Promise<AutomationRuleRow | null> {
  const db = getFirestoreDb();
  const snap = await db.collection(AUTOMATION_RULES).doc(ruleId).get();
  return snap.exists ? (snap.data() as AutomationRuleDoc) : null;
}

export async function createAutomationRule(input: {
  userId: string;
  name: string;
  triggerType: "manual_link" | "channel_new_video";
  triggerConfig: Record<string, unknown>;
  actionConfig: Record<string, unknown>;
  enabled: boolean;
  dailyLimit: number;
  rightsConfirmed: boolean;
}): Promise<AutomationRuleRow> {
  const db = getFirestoreDb();
  const id = randomUUID();
  const nowIso = new Date().toISOString();

  const doc: AutomationRuleDoc = {
    id,
    user_id: input.userId,
    name: input.name,
    trigger_type: input.triggerType,
    trigger_config: input.triggerConfig,
    action_config: input.actionConfig,
    enabled: input.enabled,
    daily_limit: input.dailyLimit,
    last_run_at: null,
    last_video_id: null,
    rights_confirmed: input.rightsConfirmed,
    created_at: nowIso,
    updated_at: nowIso,
  };

  await db.collection(AUTOMATION_RULES).doc(id).set(doc);
  return doc;
}

export async function updateAutomationRule(
  ruleId: string,
  userId: string,
  patch: Partial<Pick<AutomationRuleDoc, "name" | "enabled" | "daily_limit">>,
): Promise<AutomationRuleRow> {
  const db = getFirestoreDb();
  const existing = await getAutomationRuleForUser(ruleId, userId);
  if (!existing) {
    throw new Error("Automation rule not found");
  }

  const updatedAt = new Date().toISOString();
  await db
    .collection(AUTOMATION_RULES)
    .doc(ruleId)
    .update({
      ...patch,
      updated_at: updatedAt,
    });

  return {
    ...existing,
    ...patch,
    updated_at: updatedAt,
  };
}

export async function updateAutomationRuleSystem(
  ruleId: string,
  patch: Partial<Pick<AutomationRuleDoc, "last_run_at" | "last_video_id">>,
): Promise<void> {
  const db = getFirestoreDb();
  await db
    .collection(AUTOMATION_RULES)
    .doc(ruleId)
    .update({
      ...patch,
      updated_at: new Date().toISOString(),
    });
}

export async function deleteAutomationRuleForUser(ruleId: string, userId: string): Promise<void> {
  const existing = await getAutomationRuleForUser(ruleId, userId);
  if (!existing) return;
  await getFirestoreDb().collection(AUTOMATION_RULES).doc(ruleId).delete();
}

export async function listEnabledChannelRules(): Promise<AutomationRuleRow[]> {
  const db = getFirestoreDb();
  const snap = await db
    .collection(AUTOMATION_RULES)
    .where("enabled", "==", true)
    .where("trigger_type", "==", "channel_new_video")
    .where("rights_confirmed", "==", true)
    .get();

  return snap.docs.map((d) => d.data() as AutomationRuleDoc);
}
