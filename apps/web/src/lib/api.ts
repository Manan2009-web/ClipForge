import { auth } from "./firebase";
import { API_URL } from "./utils";
import type {
  AutomationActionConfig,
  AutomationRule,
  ClipRecord,
  ConnectedAccount,
  JobRecord,
  JobSettings,
  PublishCapabilities,
  PublishQueueItem,
  UsageInfo,
  VideoMetadata,
} from "@/types/clipforge";

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code?: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

async function getAuthHeader(): Promise<string> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new ApiError(401, "You are signed out. Sign in again to continue.", "NO_SESSION");
  }
  const token = await currentUser.getIdToken();
  return `Bearer ${token}`;
}

async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const auth = await getAuthHeader();
  const headers = new Headers(init.headers);
  headers.set("Authorization", auth);
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, { ...init, headers });
  } catch {
    throw new ApiError(
      0,
      `Could not reach the ClipForge API at ${API_URL}. Make sure the API server is running.`,
      "NETWORK_ERROR",
    );
  }

  const text = await res.text();
  let parsed: Record<string, unknown> = {};
  if (text) {
    try {
      parsed = JSON.parse(text) as Record<string, unknown>;
    } catch {
      parsed = { error: text };
    }
  }

  if (!res.ok) {
    const message =
      typeof parsed["error"] === "string"
        ? parsed["error"]
        : `Request failed with status ${res.status}`;
    const code = typeof parsed["code"] === "string" ? parsed["code"] : undefined;
    throw new ApiError(res.status, message, code);
  }

  return parsed as T;
}

// ── Metadata & Jobs (Phases 2–4) ───────────────────────────────────────────

export function fetchVideoMetadata(url: string) {
  return apiRequest<{
    metadata: VideoMetadata;
    limits: { maxSourceMinutes: number; exceedsMaxDuration: boolean };
  }>("/api/metadata", {
    method: "POST",
    body: JSON.stringify({ url }),
  });
}

export function fetchUsage() {
  return apiRequest<UsageInfo>("/api/usage");
}

export function createJob(payload: {
  url: string;
  settings: JobSettings;
  rightsConfirmed: boolean;
}) {
  return apiRequest<{ job: JobRecord }>("/api/jobs", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function listJobs(params?: {
  search?: string | undefined;
  status?: string | undefined;
  from?: string | undefined;
  to?: string | undefined;
  limit?: number | undefined;
  offset?: number | undefined;
}) {
  const qs = new URLSearchParams();
  if (params?.search) qs.set("search", params.search);
  if (params?.status && params.status !== "all") qs.set("status", params.status);
  if (params?.from) qs.set("from", params.from);
  if (params?.to) qs.set("to", params.to);
  if (params?.limit) qs.set("limit", String(params.limit));
  if (params?.offset) qs.set("offset", String(params.offset));
  const query = qs.toString();
  return apiRequest<{ jobs: JobRecord[]; total: number }>(
    `/api/jobs${query ? `?${query}` : ""}`,
  );
}

export function getJob(jobId: string) {
  return apiRequest<{ job: JobRecord; clips: ClipRecord[] }>(`/api/jobs/${jobId}`);
}

export function rerunJob(jobId: string, rightsConfirmed: boolean) {
  return apiRequest<{ job: JobRecord }>(`/api/jobs/${jobId}/rerun`, {
    method: "POST",
    body: JSON.stringify({ rightsConfirmed }),
  });
}

export function deleteJob(jobId: string) {
  return apiRequest<{ deleted: boolean }>(`/api/jobs/${jobId}`, {
    method: "DELETE",
  });
}

// ── Clips (Phase 3) ────────────────────────────────────────────────────────

export function updateClip(
  clipId: string,
  patch: {
    chosen_title?: string | undefined;
    description?: string | undefined;
    hashtags?: string[] | undefined;
    hook?: string | undefined;
  },
) {
  return apiRequest<{ clip: ClipRecord }>(`/api/clips/${clipId}`, {
    method: "PATCH",
    body: JSON.stringify(patch),
  });
}

export function regenerateClipMetadata(clipId: string) {
  return apiRequest<{ clip: ClipRecord }>(`/api/clips/${clipId}/regenerate`, {
    method: "POST",
  });
}

export function getClipDownloadUrl(clipId: string) {
  return apiRequest<{ url: string }>(`/api/clips/${clipId}/download`);
}

export function deleteClip(clipId: string) {
  return apiRequest<{ deleted: boolean }>(`/api/clips/${clipId}`, {
    method: "DELETE",
  });
}

// ── Publishing (Phase 5) ───────────────────────────────────────────────────

export function listConnectedAccounts() {
  return apiRequest<{
    accounts: ConnectedAccount[];
    capabilities: PublishCapabilities;
  }>("/api/publish/accounts");
}

export function getYoutubeAuthUrl() {
  return apiRequest<{ url: string }>("/api/publish/youtube/auth-url");
}

export function getInstagramAuthUrl() {
  return apiRequest<{ url: string }>("/api/publish/instagram/auth-url");
}

export function disconnectAccount(provider: "youtube" | "instagram") {
  return apiRequest<{ disconnected: string }>(`/api/publish/accounts/${provider}`, {
    method: "DELETE",
  });
}

export function listPublishQueue() {
  return apiRequest<{ items: PublishQueueItem[] }>("/api/publish/queue");
}

export function queueClipPublish(payload: {
  clipId: string;
  provider: "youtube" | "instagram";
  mode: "approval_queue" | "scheduled" | "publish_now";
  scheduledFor?: string | undefined;
  privacyStatus?: "public" | "unlisted" | "private" | undefined;
  title?: string | undefined;
  description?: string | undefined;
  hashtags?: string[] | undefined;
}) {
  return apiRequest<{ item: PublishQueueItem }>("/api/publish/queue", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function approvePublishItem(id: string) {
  return apiRequest<{ item: PublishQueueItem }>(`/api/publish/queue/${id}/approve`, {
    method: "POST",
  });
}

export function cancelPublishItem(id: string) {
  return apiRequest<{ removed: boolean }>(`/api/publish/queue/${id}`, {
    method: "DELETE",
  });
}

// ── Automations (Phase 6) ──────────────────────────────────────────────────

export function listAutomations() {
  return apiRequest<{ rules: AutomationRule[] }>("/api/automations");
}

export function createAutomation(payload: {
  name: string;
  trigger_type: "manual_link" | "channel_new_video";
  trigger_config: { channelUrl?: string };
  action_config: AutomationActionConfig;
  enabled: boolean;
  daily_limit: number;
  rights_confirmed: boolean;
}) {
  return apiRequest<{ rule: AutomationRule }>("/api/automations", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateAutomation(
  id: string,
  patch: { name?: string; enabled?: boolean; daily_limit?: number },
) {
  return apiRequest<{ rule: AutomationRule }>(`/api/automations/${id}`, {
    method: "PATCH",
    body: JSON.stringify(patch),
  });
}

export function runAutomation(id: string, url?: string) {
  return apiRequest<{ jobId: string }>(`/api/automations/${id}/run`, {
    method: "POST",
    body: JSON.stringify(url ? { url } : {}),
  });
}

export function deleteAutomation(id: string) {
  return apiRequest<{ deleted: boolean }>(`/api/automations/${id}`, {
    method: "DELETE",
  });
}
