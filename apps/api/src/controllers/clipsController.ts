import type { Response } from "express";
import type { AuthenticatedRequest } from "../middleware/auth.js";
import { AppError, requireParam } from "../middleware/error.js";
import { updateClipSchema, type VideoMetadata } from "../schemas/job.js";
import {
  deleteClipForUser,
  getClipByIdForUser,
  updateClipForUser,
} from "../repositories/clipRepository.js";
import { getJobByIdForUser } from "../repositories/jobRepository.js";
import { getSignedClipUrl, removeStorageFiles } from "../services/uploader.js";
import { regenerateClipMetadata } from "../services/highlighter.js";

export async function updateClipHandler(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const clipId = requireParam(req, "id");

  const existing = await getClipByIdForUser(clipId, req.userId);
  if (!existing) throw new AppError(404, "Clip not found", "CLIP_NOT_FOUND");

  const body = updateClipSchema.parse(req.body);
  const updated = await updateClipForUser(clipId, req.userId, {
    ...(body.chosen_title !== undefined ? { chosen_title: body.chosen_title } : {}),
    ...(body.description !== undefined ? { description: body.description } : {}),
    ...(body.hashtags !== undefined ? { hashtags: body.hashtags } : {}),
    ...(body.hook !== undefined ? { hook: body.hook } : {}),
  });

  const [videoUrl, thumbnailUrl] = await Promise.all([
    getSignedClipUrl(updated.storage_path, 3600),
    getSignedClipUrl(updated.thumbnail_path, 3600),
  ]);

  res.json({
    clip: {
      ...updated,
      video_url: videoUrl,
      thumbnail_url: thumbnailUrl,
    },
  });
}

export async function regenerateClipHandler(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const clipId = requireParam(req, "id");

  const clip = await getClipByIdForUser(clipId, req.userId);
  if (!clip) throw new AppError(404, "Clip not found", "CLIP_NOT_FOUND");

  const job = await getJobByIdForUser(clip.job_id, req.userId);
  const sourceMeta = (job?.source_meta ?? {}) as Partial<VideoMetadata>;

  const regenerated = await regenerateClipMetadata({
    sourceTitle: sourceMeta.title ?? "YouTube video",
    currentTitle: clip.chosen_title,
    currentDescription: clip.description,
    reason: clip.reason,
  });

  const updated = await updateClipForUser(clipId, req.userId, {
    titles: regenerated.titles,
    chosen_title: regenerated.titles[0] ?? clip.chosen_title,
    description: regenerated.description,
    hashtags: regenerated.hashtags,
    hook: regenerated.hook,
  });

  const [videoUrl, thumbnailUrl] = await Promise.all([
    getSignedClipUrl(updated.storage_path, 3600),
    getSignedClipUrl(updated.thumbnail_path, 3600),
  ]);

  res.json({
    clip: {
      ...updated,
      video_url: videoUrl,
      thumbnail_url: thumbnailUrl,
    },
  });
}

export async function downloadClipHandler(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const clipId = requireParam(req, "id");

  const clip = await getClipByIdForUser(clipId, req.userId);
  if (!clip || !clip.storage_path) {
    throw new AppError(404, "Clip file not found", "CLIP_FILE_NOT_FOUND");
  }

  const safeName = (clip.chosen_title ?? "clipforge-clip")
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60);

  const downloadUrl = await getSignedClipUrl(
    clip.storage_path,
    300,
    `${safeName || "clip"}.mp4`,
  );

  if (!downloadUrl) {
    throw new AppError(500, "Could not generate download link.");
  }

  res.json({ url: downloadUrl });
}

export async function deleteClipHandler(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const clipId = requireParam(req, "id");

  const clip = await getClipByIdForUser(clipId, req.userId);
  if (!clip) throw new AppError(404, "Clip not found", "CLIP_NOT_FOUND");

  await removeStorageFiles([clip.storage_path, clip.thumbnail_path]);
  await deleteClipForUser(clipId, req.userId);

  res.json({ deleted: true });
}
