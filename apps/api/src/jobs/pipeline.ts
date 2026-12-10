import { randomUUID } from "crypto";
import { join } from "path";
import { cleanupJobTempDir, createJobTempDir } from "../lib/cleanup.js";
import { logger } from "../lib/logger.js";
import {
  jobSettingsSchema,
  type VideoMetadata,
} from "../schemas/job.js";
import { getJobById, updateJobProgress } from "../repositories/jobRepository.js";
import { insertClipRow } from "../repositories/clipRepository.js";
import { incrementUsageCounter } from "../repositories/usageRepository.js";
import { downloadYoutubeSource } from "../services/ytdlp.js";
import { transcribeSource } from "../services/transcriber.js";
import { detectHighlights } from "../services/highlighter.js";
import { writeClipAssSubtitles } from "../services/subtitles.js";
import { getTargetDimensions, renderClip } from "../services/clipper.js";
import { uploadClipFiles } from "../services/uploader.js";
import { onJobClipsCompleted } from "../services/automations.js";

export interface ProcessJobPayload {
  jobId: string;
  userId: string;
  automationRuleId?: string;
}

export async function processClipJob(payload: ProcessJobPayload): Promise<void> {
  const { jobId, userId, automationRuleId } = payload;
  const job = await getJobById(jobId);
  if (!job) {
    logger.warn({ jobId }, "Job row missing when worker picked up task");
    return;
  }

  let tempDir: string | null = null;

  try {
    tempDir = await createJobTempDir(jobId);
    const settings = jobSettingsSchema.parse(job.settings);
    const sourceMeta = (job.source_meta ?? {}) as Partial<VideoMetadata>;

    // 1. Download source video + captions
    await updateJobProgress(jobId, {
      status: "processing",
      stage: "downloading",
      progress: 8,
      error: null,
    });

    const downloadResult = await downloadYoutubeSource(job.source_url, tempDir, {
      isLive: Boolean(sourceMeta.isLive),
      ...(settings.liveCapture ? { liveCapture: settings.liveCapture } : {}),
      subtitleLanguage: settings.subtitles.language,
      onProgress: (pct) => {
        const mapped = Math.min(26, 8 + Math.round(pct * 0.18));
        void updateJobProgress(jobId, { progress: mapped }).catch(() => undefined);
      },
    });

    // 2. Transcribe (captions or Gemini audio)
    await updateJobProgress(jobId, {
      stage: "transcribing",
      progress: 30,
    });

    const transcript = await transcribeSource({
      videoPath: downloadResult.videoPath,
      subtitlePath: downloadResult.subtitlePath,
      workDir: tempDir,
      sourceLanguage: settings.subtitles.language,
      translateTo: settings.subtitles.translateTo,
    });

    // 3. Find viral moments & generate metadata via Gemini
    await updateJobProgress(jobId, {
      stage: "finding_moments",
      progress: 48,
    });

    const moments = await detectHighlights({
      title: sourceMeta.title ?? "YouTube video",
      durationS: sourceMeta.durationS ?? 0,
      transcript,
      settings,
    });

    // 4-7. Cut, crop, subtitle, export, and upload each clip
    const { width, height } = getTargetDimensions(settings.aspectRatio, settings.quality);
    const createdClipIds: string[] = [];

    for (let idx = 0; idx < moments.length; idx++) {
      const moment = moments[idx];
      if (!moment) continue;

      const clipId = randomUUID();
      const baseProgress = 55 + Math.round((idx / moments.length) * 35);

      await updateJobProgress(jobId, {
        stage: settings.subtitles.enabled ? "subtitling" : "cutting_and_cropping",
        progress: Math.min(90, baseProgress),
      });

      let assPath: string | null = null;
      if (settings.subtitles.enabled) {
        const candidateAss = join(tempDir, `clip-${clipId}.ass`);
        const hasLines = await writeClipAssSubtitles({
          outPath: candidateAss,
          clipStartS: moment.start,
          clipEndS: moment.end,
          transcript,
          style: settings.subtitles.style,
          position: settings.subtitles.position,
          playResX: width,
          playResY: height,
        });
        if (hasLines) assPath = candidateAss;
      }

      const clipOutputPath = join(tempDir, `clip-${clipId}.mp4`);
      const thumbOutputPath = join(tempDir, `clip-${clipId}.jpg`);

      await renderClip({
        sourcePath: downloadResult.videoPath,
        outputPath: clipOutputPath,
        thumbnailPath: thumbOutputPath,
        startS: moment.start,
        endS: moment.end,
        aspectRatio: settings.aspectRatio,
        quality: settings.quality,
        assSubtitlePath: assPath,
      });

      await updateJobProgress(jobId, {
        stage: "uploading",
        progress: Math.min(95, baseProgress + Math.round(30 / moments.length)),
      });

      const uploaded = await uploadClipFiles({
        userId,
        jobId,
        clipId,
        videoFilePath: clipOutputPath,
        thumbnailFilePath: thumbOutputPath,
      });

      await insertClipRow({
        id: clipId,
        job_id: jobId,
        user_id: userId,
        storage_path: uploaded.storagePath,
        thumbnail_path: uploaded.thumbnailPath,
        start_s: moment.start,
        end_s: moment.end,
        duration_s: Number((moment.end - moment.start).toFixed(2)),
        score: moment.score,
        reason: moment.reason,
        titles: moment.titles,
        chosen_title: moment.titles[0] ?? null,
        description: moment.description,
        hashtags: moment.hashtags,
        hook: moment.hook,
        status: "ready",
      });

      createdClipIds.push(clipId);
    }

    await updateJobProgress(jobId, {
      stage: "saving",
      progress: 98,
    });

    await incrementUsageCounter(userId, { clips: createdClipIds.length });

    await updateJobProgress(jobId, {
      status: "done",
      stage: "done",
      progress: 100,
    });

    if (automationRuleId && createdClipIds.length > 0) {
      await onJobClipsCompleted({
        userId,
        ruleId: automationRuleId,
        clipIds: createdClipIds,
      }).catch((err) => {
        logger.warn({ err, jobId, automationRuleId }, "Post-job automation hook failed");
      });
    }

    logger.info({ jobId, clipsCreated: createdClipIds.length }, "ClipForge job completed");
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown pipeline error";
    logger.error({ err, jobId }, "ClipForge job failed");
    await updateJobProgress(jobId, {
      status: "failed",
      stage: "failed",
      error: message.slice(0, 1000),
    }).catch(() => undefined);
  } finally {
    await cleanupJobTempDir(tempDir);
  }
}
