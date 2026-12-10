export type SubtitleStyle = "bold" | "minimal" | "boxed" | "karaoke";
export type SubtitlePosition = "bottom" | "middle" | "top";
export type AspectRatio = "9:16" | "1:1" | "4:5";
export type ExportQuality = "720p" | "1080p";
export type ToneHint = "auto" | "funny" | "educational" | "emotional" | "hype";
export type ClipLength = "15" | "30" | "45" | "60" | "90" | "120" | "180" | "auto";

export const SUPPORTED_LANGUAGES = [
  "English",
  "Hindi",
  "Gujarati",
  "Spanish",
  "French",
  "German",
  "Portuguese",
  "Japanese",
  "Korean",
  "Arabic",
] as const;

export interface JobSettings {
  clipCount: "auto" | number;
  clipLength: ClipLength;
  aspectRatio: AspectRatio;
  quality: ExportQuality;
  subtitles: {
    enabled: boolean;
    style: SubtitleStyle;
    position: SubtitlePosition;
    language: string;
    translateTo: string;
  };
  tone: ToneHint;
  liveCapture?: {
    mode: "last_minutes" | "record_minutes";
    minutes: number;
  };
}

export const DEFAULT_JOB_SETTINGS: JobSettings = {
  clipCount: "auto",
  clipLength: "auto",
  aspectRatio: "9:16",
  quality: "1080p",
  subtitles: {
    enabled: true,
    style: "bold",
    position: "bottom",
    language: "English",
    translateTo: "none",
  },
  tone: "auto",
};

export interface VideoMetadata {
  videoId: string;
  normalizedUrl: string;
  title: string;
  channel: string;
  channelId: string | null;
  channelUrl: string | null;
  thumbnail: string | null;
  durationS: number;
  isLive: boolean;
  wasLive: boolean;
  uploadDate: string | null;
}

export interface JobRecord {
  id: string;
  user_id: string;
  status: "pending" | "processing" | "done" | "failed";
  stage: string | null;
  progress: number;
  source_url: string;
  source_meta: VideoMetadata | null;
  settings: JobSettings;
  rights_confirmed: boolean;
  error: string | null;
  created_at: string;
  updated_at: string;
  clip_count?: number;
}

export interface ClipRecord {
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
  video_url: string | null;
  thumbnail_url: string | null;
}

export interface UsageInfo {
  date: string;
  jobsCreated: number;
  clipsExported: number;
  maxJobsPerDay: number;
  maxSourceMinutes: number;
}

export interface ConnectedAccount {
  id: string;
  provider: "youtube" | "instagram";
  channel_id: string;
  channel_name: string;
  expires_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface PublishCapabilities {
  youtubeConfigured: boolean;
  instagramConfigured: boolean;
  encryptionConfigured: boolean;
}

export interface PublishQueueItem {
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
  metadata: {
    title?: string;
    description?: string;
    hashtags?: string[];
  };
  created_at: string;
  updated_at: string;
  clip: {
    id: string;
    chosen_title: string | null;
    score: number;
    duration_s: number;
    job_id: string;
  } | null;
}

export interface AutomationActionConfig {
  settings: JobSettings;
  publishMode: "approval_queue" | "auto_publish";
  targetProviders: Array<"youtube" | "instagram">;
  scheduleDelayMinutes: number;
  privacyStatus: "public" | "unlisted" | "private";
}

export interface AutomationRule {
  id: string;
  user_id: string;
  name: string;
  trigger_type: "manual_link" | "channel_new_video";
  trigger_config: { channelUrl?: string };
  action_config: AutomationActionConfig;
  enabled: boolean;
  daily_limit: number;
  last_run_at: string | null;
  last_video_id: string | null;
  rights_confirmed: boolean;
  created_at: string;
  updated_at: string;
}
