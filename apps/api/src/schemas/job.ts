import { z } from "zod";

export const SUBTITLE_STYLES = ["bold", "minimal", "boxed", "karaoke"] as const;
export const SUBTITLE_POSITIONS = ["bottom", "middle", "top"] as const;
export const ASPECT_RATIOS = ["9:16", "1:1", "4:5"] as const;
export const EXPORT_QUALITIES = ["720p", "1080p"] as const;
export const TONE_HINTS = ["auto", "funny", "educational", "emotional", "hype"] as const;
export const CLIP_LENGTHS = ["15", "30", "45", "60", "90", "120", "180", "auto"] as const;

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

export const subtitleSettingsSchema = z.object({
  enabled: z.boolean().default(true),
  style: z.enum(SUBTITLE_STYLES).default("bold"),
  position: z.enum(SUBTITLE_POSITIONS).default("bottom"),
  language: z.string().min(2).max(40).default("English"),
  translateTo: z.string().min(2).max(40).default("none"),
});

export const liveCaptureSchema = z.object({
  mode: z.enum(["last_minutes", "record_minutes"]),
  minutes: z.coerce.number().int().min(1).max(30),
});

export const jobSettingsSchema = z.object({
  clipCount: z.union([z.literal("auto"), z.coerce.number().int().min(1).max(20)]).default("auto"),
  clipLength: z.enum(CLIP_LENGTHS).default("auto"),
  aspectRatio: z.enum(ASPECT_RATIOS).default("9:16"),
  quality: z.enum(EXPORT_QUALITIES).default("1080p"),
  subtitles: subtitleSettingsSchema.default({}),
  tone: z.enum(TONE_HINTS).default("auto"),
  liveCapture: liveCaptureSchema.optional(),
});

export type JobSettings = z.infer<typeof jobSettingsSchema>;

export const metadataRequestSchema = z.object({
  url: z.string().min(1, "YouTube URL is required").max(500),
});

export const createJobRequestSchema = z.object({
  url: z.string().min(1, "YouTube URL is required").max(500),
  settings: jobSettingsSchema.default({}),
  rightsConfirmed: z.literal(true, {
    errorMap: () => ({
      message: "You must confirm that you own or have permission to use this content.",
    }),
  }),
  automationRuleId: z.string().uuid().optional(),
});

export const rerunJobRequestSchema = z.object({
  rightsConfirmed: z.literal(true, {
    errorMap: () => ({
      message: "You must confirm content ownership or permission before re-running.",
    }),
  }),
});

export const updateClipSchema = z.object({
  chosen_title: z.string().min(1).max(120).optional(),
  description: z.string().max(5000).optional(),
  hashtags: z.array(z.string().min(1).max(50)).max(30).optional(),
  hook: z.string().max(300).optional(),
});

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

export const geminiMomentSchema = z.object({
  start: z.number().min(0),
  end: z.number().positive(),
  score: z.number().min(0).max(100),
  reason: z.string().min(1).max(400),
  titles: z.array(z.string().min(1).max(120)).min(1).max(5),
  description: z.string().min(1).max(3000),
  hashtags: z.array(z.string().min(1).max(60)).min(1).max(15),
  hook: z.string().min(1).max(300),
});

export const geminiHighlightsResponseSchema = z.object({
  moments: z.array(geminiMomentSchema).min(1).max(20),
});

export type GeminiMoment = z.infer<typeof geminiMomentSchema>;
