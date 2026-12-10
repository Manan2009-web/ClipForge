import { z } from "zod";
import { env } from "../lib/env.js";
import { logger } from "../lib/logger.js";
import { enqueueProcessJob, isQueueAvailable } from "../lib/jobQueue.js";
import { AppError } from "../middleware/error.js";
import { jobSettingsSchema, type JobSettings } from "../schemas/job.js";
import {
  getAutomationRuleById,
  listEnabledChannelRules,
  updateAutomationRuleSystem,
} from "../repositories/automationRepository.js";
import { createJobRow } from "../repositories/jobRepository.js";
import { getDailyUsage, incrementUsageCounter } from "../repositories/usageRepository.js";
import { countPublishedTodayByRule, createPublishLog } from "../repositories/publishRepository.js";
import { fetchVideoMetadata } from "./ytdlp.js";
import { validateAndNormalizeYoutubeUrl, validateYoutubeChannelUrl } from "./youtubeUrl.js";
import { requireGeminiKey } from "./gemini.js";

export const automationActionConfigSchema = z.object({
  settings: jobSettingsSchema.default({}),
  publishMode: z.enum(["approval_queue", "auto_publish"]).default("approval_queue"),
  targetProviders: z.array(z.enum(["youtube", "instagram"])).default([]),
  scheduleDelayMinutes: z.coerce.number().int().min(0).max(10080).default(0),
  privacyStatus: z.enum(["public", "unlisted", "private"]).default("private"),
});

export type AutomationActionConfig = z.infer<typeof automationActionConfigSchema>;

export const createAutomationRuleSchema = z.object({
  name: z.string().min(2, "Rule name is required").max(80),
  trigger_type: z.enum(["manual_link", "channel_new_video"]),
  trigger_config: z
    .object({
      channelUrl: z.string().optional(),
    })
    .default({}),
  action_config: automationActionConfigSchema,
  enabled: z.boolean().default(true),
  daily_limit: z.coerce.number().int().min(1).max(30).default(5),
  rights_confirmed: z.literal(true, {
    errorMap: () => ({
      message: "You must confirm that you own or have permission to clip videos triggered by this rule.",
    }),
  }),
});

/**
 * Resolves the latest video URL from a YouTube channel via its public RSS feed or channel HTML.
 */
export async function fetchLatestChannelVideoUrl(channelUrl: string): Promise<{
  videoId: string;
  videoUrl: string;
} | null> {
  const cleanChannelUrl = validateYoutubeChannelUrl(channelUrl);

  let channelId: string | null = null;
  const directMatch = cleanChannelUrl.match(/youtube\.com\/channel\/(UC[a-zA-Z0-9_-]+)/);
  if (directMatch?.[1]) {
    channelId = directMatch[1];
  } else {
    // Fetch channel page to extract channel_id for RSS feed
    const pageRes = await fetch(cleanChannelUrl, {
      headers: { "User-Agent": "Mozilla/5.0 (compatible; ClipForge/1.0)" },
    });
    if (pageRes.ok) {
      const html = await pageRes.text();
      const metaMatch =
        html.match(/<meta\s+itemprop="channelId"\s+content="(UC[a-zA-Z0-9_-]+)"/i) ??
        html.match(/"externalId":"(UC[a-zA-Z0-9_-]+)"/);
      if (metaMatch?.[1]) {
        channelId = metaMatch[1];
      }
    }
  }

  if (!channelId) {
    return null;
  }

  const rssUrl = `https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`;
  const rssRes = await fetch(rssUrl);
  if (!rssRes.ok) return null;

  const xml = await rssRes.text();
  const vidMatch = xml.match(/<yt:videoId>([a-zA-Z0-9_-]+)<\/yt:videoId>/);
  if (!vidMatch?.[1]) return null;

  return {
    videoId: vidMatch[1],
    videoUrl: `https://www.youtube.com/watch?v=${vidMatch[1]}`,
  };
}

/**
 * Triggers an automation rule for a specific video URL, creating and queuing a clipping job.
 */
export async function triggerAutomationForUrl(options: {
  ruleId: string;
  userId: string;
  videoUrl: string;
  settings: JobSettings;
  rightsConfirmed: boolean;
}): Promise<string> {
  requireGeminiKey();

  if (!options.rightsConfirmed) {
    throw new AppError(400, "Rights confirmation is required for automation rules.");
  }

  const usage = await getDailyUsage(options.userId);
  if (usage.jobsCreated >= env.MAX_JOBS_PER_DAY) {
    throw new AppError(
      429,
      `Daily limit reached (${usage.jobsCreated}/${env.MAX_JOBS_PER_DAY} jobs today).`,
      "DAILY_QUOTA_EXCEEDED",
    );
  }

  const { normalizedUrl } = validateAndNormalizeYoutubeUrl(options.videoUrl);
  const metadata = await fetchVideoMetadata(normalizedUrl);

  const maxSeconds = env.MAX_SOURCE_MINUTES * 60;
  if (!metadata.isLive && metadata.durationS > maxSeconds) {
    throw new AppError(
      400,
      `Video exceeds ${env.MAX_SOURCE_MINUTES}-minute limit (${Math.round(metadata.durationS / 60)}m).`,
    );
  }

  if (!isQueueAvailable()) {
    throw new AppError(503, "Job queue is unavailable.");
  }

  const job = await createJobRow({
    userId: options.userId,
    sourceUrl: metadata.normalizedUrl,
    sourceMeta: metadata,
    settings: options.settings,
    rightsConfirmed: true,
  });

  await incrementUsageCounter(options.userId, { jobs: 1 });
  await enqueueProcessJob({
    jobId: job.id,
    userId: options.userId,
    automationRuleId: options.ruleId,
  });

  await updateAutomationRuleSystem(options.ruleId, {
    last_run_at: new Date().toISOString(),
    last_video_id: metadata.videoId,
  });

  return job.id;
}

/**
 * Called by the pipeline when a job triggered by an automation rule finishes creating clips.
 * Sends clips to the Approval Queue (default) or schedules auto-publishing respecting daily_limit.
 */
export async function onJobClipsCompleted(options: {
  userId: string;
  ruleId: string;
  clipIds: string[];
}): Promise<void> {
  const rule = await getAutomationRuleById(options.ruleId);
  if (!rule || !rule.enabled) return;

  const action = automationActionConfigSchema.parse(rule.action_config);
  if (action.targetProviders.length === 0) return;

  const usedToday = await countPublishedTodayByRule(rule.id);
  let remaining = Math.max(0, rule.daily_limit - usedToday);
  if (remaining === 0) {
    logger.info({ ruleId: rule.id }, "Automation daily publish limit reached; skipping queue");
    return;
  }

  const scheduledFor =
    action.publishMode === "auto_publish"
      ? new Date(Date.now() + action.scheduleDelayMinutes * 60_000).toISOString()
      : null;

  for (const clipId of options.clipIds) {
    for (const provider of action.targetProviders) {
      if (remaining <= 0) break;
      await createPublishLog({
        userId: options.userId,
        clipId,
        provider,
        status: action.publishMode === "auto_publish" ? "scheduled" : "queued",
        scheduledFor,
        privacyStatus: action.privacyStatus,
        ruleId: rule.id,
      });
      remaining -= 1;
    }
    if (remaining <= 0) break;
  }
}

/**
 * Periodic worker task that checks all enabled channel_new_video automation rules.
 */
export async function pollChannelAutomations(): Promise<void> {
  const rules = await listEnabledChannelRules();
  if (rules.length === 0) return;

  for (const rule of rules) {
    try {
      const cfg = (rule.trigger_config ?? {}) as { channelUrl?: string };
      if (!cfg.channelUrl) continue;

      const latest = await fetchLatestChannelVideoUrl(cfg.channelUrl);
      if (!latest || latest.videoId === rule.last_video_id) {
        continue;
      }

      const action = automationActionConfigSchema.parse(rule.action_config);
      await triggerAutomationForUrl({
        ruleId: rule.id,
        userId: rule.user_id,
        videoUrl: latest.videoUrl,
        settings: action.settings,
        rightsConfirmed: rule.rights_confirmed,
      });
    } catch (err) {
      logger.warn({ err, ruleId: rule.id }, "Channel automation check failed");
    }
  }
}
