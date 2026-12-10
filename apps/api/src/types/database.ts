export interface ProfileDoc {
  id: string;
  display_name: string | null;
  avatar_url: string | null;
  email: string | null;
  created_at: string;
  updated_at: string;
}

export interface JobDoc {
  id: string;
  user_id: string;
  status: "pending" | "processing" | "done" | "failed";
  stage: string | null;
  progress: number;
  source_url: string;
  source_meta: Record<string, unknown> | null;
  settings: Record<string, unknown>;
  rights_confirmed: boolean;
  error: string | null;
  created_at: string;
  updated_at: string;
}

export interface ClipDoc {
  id: string;
  job_id: string;
  user_id: string;
  storage_path: string | null;
  thumbnail_path: string | null;
  start_s: number;
  end_s: number;
  duration_s: number;
  score: number;
  reason: string;
  titles: string[];
  chosen_title: string | null;
  description: string;
  hashtags: string[];
  hook: string;
  status: "processing" | "ready" | "failed" | "deleted";
  created_at: string;
  updated_at: string;
}

export interface ConnectedAccountDoc {
  id: string;
  user_id: string;
  provider: "youtube" | "instagram";
  channel_id: string;
  channel_name: string;
  encrypted_access_token: string;
  encrypted_refresh_token: string | null;
  token_iv: string;
  token_tag: string;
  expires_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface AutomationRuleDoc {
  id: string;
  user_id: string;
  name: string;
  trigger_type: "manual_link" | "channel_new_video";
  trigger_config: Record<string, unknown>;
  action_config: Record<string, unknown>;
  enabled: boolean;
  daily_limit: number;
  last_run_at: string | null;
  last_video_id: string | null;
  rights_confirmed: boolean;
  created_at: string;
  updated_at: string;
}

export interface PublishLogDoc {
  id: string;
  user_id: string;
  clip_id: string;
  provider: "youtube" | "instagram";
  platform_id: string | null;
  platform_url: string | null;
  status: "queued" | "scheduled" | "pending" | "published" | "failed" | "cancelled";
  error: string | null;
  scheduled_for: string | null;
  privacy_status: "public" | "unlisted" | "private";
  rule_id: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface UsageCounterDoc {
  id: string;
  user_id: string;
  date: string;
  jobs_created: number;
  clips_exported: number;
  created_at: string;
  updated_at: string;
}
