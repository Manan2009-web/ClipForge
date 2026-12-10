import { getFirestoreDb } from "../lib/firebase.js";
import { logger } from "../lib/logger.js";
import { AppError } from "../middleware/error.js";
import { getClipByIdForUser } from "../repositories/clipRepository.js";
import {
  listDueScheduledPublishes,
  listPublishLogsForUser,
  updatePublishLog,
  type PublishLogRow,
} from "../repositories/publishRepository.js";
import type { ClipDoc } from "../types/database.js";
import { publishClipToYoutube } from "./youtube.js";
import { publishClipToInstagram } from "./instagram.js";

/**
 * Executes a queued or scheduled publish_logs item against YouTube or Instagram.
 * Never fakes success: records any honest platform/audit error directly on the row.
 */
export async function executePublishItem(item: PublishLogRow): Promise<PublishLogRow> {
  const clip = await getClipByIdForUser(item.clip_id, item.user_id);
  if (!clip || !clip.storage_path) {
    return updatePublishLog(item.id, {
      status: "failed",
      error: "Clip video file no longer exists in storage.",
    });
  }

  await updatePublishLog(item.id, { status: "pending", error: null });

  const meta = (item.metadata ?? {}) as {
    title?: string;
    description?: string;
    hashtags?: string[];
  };
  const title = meta.title ?? clip.chosen_title ?? "ClipForge Short";
  const description = meta.description ?? clip.description ?? "";
  const hashtags = meta.hashtags ?? clip.hashtags ?? [];

  try {
    if (item.provider === "youtube") {
      const result = await publishClipToYoutube({
        userId: item.user_id,
        storagePath: clip.storage_path,
        title,
        description,
        hashtags,
        privacyStatus: item.privacy_status,
      });

      return await updatePublishLog(item.id, {
        status: "published",
        platform_id: result.videoId,
        platform_url: result.videoUrl,
        privacy_status: result.effectivePrivacy,
        error: result.warning ?? null,
      });
    }

    const caption = `${title}\n\n${description}\n\n${hashtags.map((h) => `#${h.replace(/^#/, "")}`).join(" ")}`.trim();
    const igResult = await publishClipToInstagram({
      userId: item.user_id,
      storagePath: clip.storage_path,
      caption,
    });

    return await updatePublishLog(item.id, {
      status: "published",
      platform_id: igResult.mediaId,
      platform_url: igResult.permalink,
      error: null,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Publishing failed";
    logger.warn({ err, publishId: item.id, provider: item.provider }, "Publish attempt failed");

    const updated = await updatePublishLog(item.id, {
      status: "failed",
      error: message.slice(0, 1000),
    });

    if (err instanceof AppError) {
      throw err;
    }
    return updated;
  }
}

/**
 * Periodic worker task that publishes items whose scheduled_for timestamp has passed.
 */
export async function processDueScheduledPublishes(): Promise<void> {
  const due = await listDueScheduledPublishes();
  if (due.length === 0) return;

  for (const item of due) {
    try {
      await executePublishItem(item);
    } catch (err) {
      logger.warn({ err, publishId: item.id }, "Scheduled publish failed");
    }
  }
}

/**
 * Loads publish logs enriched with clip titles & thumbnails for the UI queue.
 */
export async function listEnrichedPublishLogs(userId: string) {
  const rows = await listPublishLogsForUser(userId);
  if (rows.length === 0) return [];

  const db = getFirestoreDb();
  const clipIds = [...new Set(rows.map((r) => r.clip_id))];
  const clipMap = new Map<
    string,
    { id: string; chosen_title: string | null; score: number; duration_s: number; job_id: string }
  >();

  for (let i = 0; i < clipIds.length; i += 10) {
    const chunk = clipIds.slice(i, i + 10);
    const snap = await db.collection("clips").where("id", "in", chunk).get();
    for (const d of snap.docs) {
      const c = d.data() as ClipDoc;
      clipMap.set(c.id, {
        id: c.id,
        chosen_title: c.chosen_title,
        score: c.score,
        duration_s: c.duration_s,
        job_id: c.job_id,
      });
    }
  }

  return rows.map((row) => ({
    ...row,
    clip: clipMap.get(row.clip_id) ?? null,
  }));
}
