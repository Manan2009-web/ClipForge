import type { Response } from "express";
import { z } from "zod";
import type { AuthenticatedRequest } from "../middleware/auth.js";
import { AppError, requireParam } from "../middleware/error.js";
import { env } from "../lib/env.js";
import { enqueueProcessJob, isQueueAvailable } from "../lib/jobQueue.js";
import {
  createJobRequestSchema,
  jobSettingsSchema,
  metadataRequestSchema,
  rerunJobRequestSchema,
  type VideoMetadata,
} from "../schemas/job.js";
import { fetchVideoMetadata } from "../services/ytdlp.js";
import { getSignedClipUrl, removeStorageFiles } from "../services/uploader.js";
import {
  createJobRow,
  deleteJobForUser,
  getJobByIdForUser,
  listJobsForUser,
} from "../repositories/jobRepository.js";
import { listClipsForJob } from "../repositories/clipRepository.js";
import { getDailyUsage, incrementUsageCounter } from "../repositories/usageRepository.js";
import { requireGeminiKey } from "../services/gemini.js";

const listJobsQuerySchema = z.object({
  search: z.string().max(120).optional(),
  status: z.enum(["pending", "processing", "done", "failed"]).optional(),
  from: z.string().optional(),
  to: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  offset: z.coerce.number().int().min(0).optional(),
});

export async function getMetadataHandler(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const { url } = metadataRequestSchema.parse(req.body);
  const metadata = await fetchVideoMetadata(url);

  const maxSeconds = env.MAX_SOURCE_MINUTES * 60;
  const exceedsMaxDuration = !metadata.isLive && metadata.durationS > maxSeconds;

  res.json({
    metadata,
    limits: {
      maxSourceMinutes: env.MAX_SOURCE_MINUTES,
      exceedsMaxDuration,
    },
  });
}

export async function createJobHandler(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  // Ensure Gemini key is configured before accepting a processing job
  requireGeminiKey();

  const body = createJobRequestSchema.parse(req.body);

  // Check daily quota
  const usage = await getDailyUsage(req.userId);
  if (usage.jobsCreated >= env.MAX_JOBS_PER_DAY) {
    throw new AppError(
      429,
      `Daily limit reached (${usage.jobsCreated}/${env.MAX_JOBS_PER_DAY} jobs today). Try again tomorrow.`,
      "DAILY_QUOTA_EXCEEDED",
    );
  }

  const metadata = await fetchVideoMetadata(body.url);
  const maxSeconds = env.MAX_SOURCE_MINUTES * 60;
  if (!metadata.isLive && metadata.durationS > maxSeconds) {
    throw new AppError(
      400,
      `This video is ${Math.round(metadata.durationS / 60)} minutes long, which exceeds the ${env.MAX_SOURCE_MINUTES}-minute maximum.`,
      "SOURCE_TOO_LONG",
    );
  }

  if (metadata.isLive && !body.settings.liveCapture) {
    throw new AppError(
      400,
      "Live streams require selecting a capture duration (e.g., record for 5 minutes) before clipping.",
      "LIVE_CAPTURE_REQUIRED",
    );
  }

  if (!isQueueAvailable()) {
    throw new AppError(
      503,
      "Job queue is unavailable because Firebase credentials are not configured.",
      "QUEUE_UNAVAILABLE",
    );
  }

  const job = await createJobRow({
    userId: req.userId,
    sourceUrl: metadata.normalizedUrl,
    sourceMeta: metadata,
    settings: body.settings,
    rightsConfirmed: body.rightsConfirmed,
  });

  await incrementUsageCounter(req.userId, { jobs: 1 });

  await enqueueProcessJob({
    jobId: job.id,
    userId: req.userId,
    ...(body.automationRuleId ? { automationRuleId: body.automationRuleId } : {}),
  });

  res.status(201).json({ job });
}

export async function listJobsHandler(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const query = listJobsQuerySchema.parse(req.query);
  const result = await listJobsForUser({
    userId: req.userId,
    ...(query.search ? { search: query.search } : {}),
    ...(query.status ? { status: query.status } : {}),
    ...(query.from ? { from: query.from } : {}),
    ...(query.to ? { to: query.to } : {}),
    ...(query.limit ? { limit: query.limit } : {}),
    ...(query.offset !== undefined ? { offset: query.offset } : {}),
  });

  res.json(result);
}

export async function getJobHandler(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const jobId = requireParam(req, "id");

  const job = await getJobByIdForUser(jobId, req.userId);
  if (!job) {
    throw new AppError(404, "Job not found", "JOB_NOT_FOUND");
  }

  const clips = await listClipsForJob(job.id, req.userId);

  const enrichedClips = await Promise.all(
    clips.map(async (clip) => {
      const [videoUrl, thumbnailUrl] = await Promise.all([
        getSignedClipUrl(clip.storage_path, 3600),
        getSignedClipUrl(clip.thumbnail_path, 3600),
      ]);
      return {
        ...clip,
        video_url: videoUrl,
        thumbnail_url: thumbnailUrl,
      };
    }),
  );

  res.json({ job, clips: enrichedClips });
}

export async function rerunJobHandler(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  requireGeminiKey();

  const jobId = requireParam(req, "id");

  const body = rerunJobRequestSchema.parse(req.body);
  const existing = await getJobByIdForUser(jobId, req.userId);
  if (!existing) {
    throw new AppError(404, "Job not found", "JOB_NOT_FOUND");
  }

  const usage = await getDailyUsage(req.userId);
  if (usage.jobsCreated >= env.MAX_JOBS_PER_DAY) {
    throw new AppError(
      429,
      `Daily limit reached (${usage.jobsCreated}/${env.MAX_JOBS_PER_DAY} jobs today). Try again tomorrow.`,
      "DAILY_QUOTA_EXCEEDED",
    );
  }

  if (!isQueueAvailable()) {
    throw new AppError(503, "Job queue is unavailable.", "QUEUE_UNAVAILABLE");
  }

  const parsedSettings = jobSettingsSchema.parse(existing.settings);
  const meta = (existing.source_meta ?? {
    videoId: "",
    normalizedUrl: existing.source_url,
    title: "YouTube video",
    channel: "Unknown",
    channelId: null,
    channelUrl: null,
    thumbnail: null,
    durationS: 0,
    isLive: false,
    wasLive: false,
    uploadDate: null,
  }) as unknown as VideoMetadata;

  const newJob = await createJobRow({
    userId: req.userId,
    sourceUrl: existing.source_url,
    sourceMeta: meta,
    settings: parsedSettings,
    rightsConfirmed: body.rightsConfirmed,
  });

  await incrementUsageCounter(req.userId, { jobs: 1 });
  await enqueueProcessJob({
    jobId: newJob.id,
    userId: req.userId,
  });

  res.status(201).json({ job: newJob });
}

export async function deleteJobHandler(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const jobId = requireParam(req, "id");

  const existing = await getJobByIdForUser(jobId, req.userId);
  if (!existing) {
    throw new AppError(404, "Job not found", "JOB_NOT_FOUND");
  }

  const clips = await listClipsForJob(jobId, req.userId);
  const storagePaths = clips.flatMap((c) => [c.storage_path, c.thumbnail_path]);
  await removeStorageFiles(storagePaths);
  await deleteJobForUser(jobId, req.userId);

  res.json({ deleted: true });
}

export async function getUsageHandler(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const usage = await getDailyUsage(req.userId);
  res.json({
    ...usage,
    maxJobsPerDay: env.MAX_JOBS_PER_DAY,
    maxSourceMinutes: env.MAX_SOURCE_MINUTES,
  });
}
