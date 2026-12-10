import type { Request, Response } from "express";
import { z } from "zod";
import type { AuthenticatedRequest } from "../middleware/auth.js";
import { AppError, requireParam } from "../middleware/error.js";
import { env } from "../lib/env.js";
import {
  createPublishLog,
  deleteConnectedAccount,
  deletePublishLogForUser,
  getPublishLogForUser,
  listConnectedAccountsForUser,
  updatePublishLog,
} from "../repositories/publishRepository.js";
import { getClipByIdForUser } from "../repositories/clipRepository.js";
import {
  buildYoutubeAuthUrl,
  handleYoutubeOAuthCallback,
} from "../services/youtube.js";
import {
  buildInstagramAuthUrl,
  handleInstagramOAuthCallback,
} from "../services/instagram.js";
import {
  executePublishItem,
  listEnrichedPublishLogs,
} from "../services/publishing.js";

const queuePublishSchema = z.object({
  clipId: z.string().uuid(),
  provider: z.enum(["youtube", "instagram"]),
  mode: z.enum(["approval_queue", "scheduled", "publish_now"]).default("approval_queue"),
  scheduledFor: z.string().datetime().optional(),
  privacyStatus: z.enum(["public", "unlisted", "private"]).default("private"),
  title: z.string().min(1).max(120).optional(),
  description: z.string().max(5000).optional(),
  hashtags: z.array(z.string()).max(30).optional(),
});

export async function listAccountsHandler(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const accounts = await listConnectedAccountsForUser(req.userId);
  res.json({
    accounts,
    capabilities: {
      youtubeConfigured: Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET),
      instagramConfigured: Boolean(env.META_APP_ID && env.META_APP_SECRET),
      encryptionConfigured: Boolean(env.TOKEN_ENCRYPTION_KEY),
    },
  });
}

export function getYoutubeAuthUrlHandler(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const url = buildYoutubeAuthUrl(req.userId);
  res.json({ url });
  return Promise.resolve();
}

export function getInstagramAuthUrlHandler(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const url = buildInstagramAuthUrl(req.userId);
  res.json({ url });
  return Promise.resolve();
}

export async function googleOAuthCallbackHandler(req: Request, res: Response): Promise<void> {
  const code = typeof req.query["code"] === "string" ? req.query["code"] : "";
  const state = typeof req.query["state"] === "string" ? req.query["state"] : "";
  const oauthErr = typeof req.query["error"] === "string" ? req.query["error"] : "";

  if (oauthErr) {
    res.redirect(`${env.WEB_ORIGIN}/settings?oauth_error=${encodeURIComponent(oauthErr)}`);
    return;
  }
  if (!code || !state) {
    res.redirect(`${env.WEB_ORIGIN}/settings?oauth_error=${encodeURIComponent("Missing OAuth code or state")}`);
    return;
  }

  try {
    await handleYoutubeOAuthCallback(code, state);
    res.redirect(`${env.WEB_ORIGIN}/settings?connected=youtube`);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "YouTube connection failed";
    res.redirect(`${env.WEB_ORIGIN}/settings?oauth_error=${encodeURIComponent(msg)}`);
  }
}

export async function metaOAuthCallbackHandler(req: Request, res: Response): Promise<void> {
  const code = typeof req.query["code"] === "string" ? req.query["code"] : "";
  const state = typeof req.query["state"] === "string" ? req.query["state"] : "";
  const oauthErr = typeof req.query["error_description"] === "string"
    ? req.query["error_description"]
    : typeof req.query["error"] === "string"
      ? req.query["error"]
      : "";

  if (oauthErr) {
    res.redirect(`${env.WEB_ORIGIN}/settings?oauth_error=${encodeURIComponent(oauthErr)}`);
    return;
  }
  if (!code || !state) {
    res.redirect(`${env.WEB_ORIGIN}/settings?oauth_error=${encodeURIComponent("Missing OAuth code or state")}`);
    return;
  }

  try {
    await handleInstagramOAuthCallback(code, state);
    res.redirect(`${env.WEB_ORIGIN}/settings?connected=instagram`);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Instagram connection failed";
    res.redirect(`${env.WEB_ORIGIN}/settings?oauth_error=${encodeURIComponent(msg)}`);
  }
}

export async function disconnectAccountHandler(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const provider = req.params["provider"];
  if (provider !== "youtube" && provider !== "instagram") {
    throw new AppError(400, "Provider must be 'youtube' or 'instagram'.");
  }
  await deleteConnectedAccount(req.userId, provider);
  res.json({ disconnected: provider });
}

export async function listQueueHandler(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const items = await listEnrichedPublishLogs(req.userId);
  res.json({ items });
}

export async function createQueueItemHandler(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const body = queuePublishSchema.parse(req.body);
  const clip = await getClipByIdForUser(body.clipId, req.userId);
  if (!clip) {
    throw new AppError(404, "Clip not found", "CLIP_NOT_FOUND");
  }

  const item = await createPublishLog({
    userId: req.userId,
    clipId: clip.id,
    provider: body.provider,
    status: body.mode === "scheduled" ? "scheduled" : "queued",
    scheduledFor: body.mode === "scheduled" ? (body.scheduledFor ?? new Date().toISOString()) : null,
    privacyStatus: body.privacyStatus,
    metadata: {
      title: body.title ?? clip.chosen_title ?? "ClipForge Short",
      description: body.description ?? clip.description,
      hashtags: body.hashtags ?? clip.hashtags,
    },
  });

  if (body.mode === "publish_now") {
    const published = await executePublishItem(item);
    res.status(201).json({ item: published });
    return;
  }

  res.status(201).json({ item });
}

export async function approveQueueItemHandler(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const id = requireParam(req, "id");

  const existing = await getPublishLogForUser(id, req.userId);
  if (!existing) {
    throw new AppError(404, "Publish queue item not found");
  }

  const published = await executePublishItem(existing);
  res.json({ item: published });
}

export async function cancelQueueItemHandler(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const id = requireParam(req, "id");

  const existing = await getPublishLogForUser(id, req.userId);
  if (!existing) {
    throw new AppError(404, "Publish queue item not found");
  }

  if (existing.status === "queued" || existing.status === "scheduled") {
    await updatePublishLog(id, { status: "cancelled" });
  } else {
    await deletePublishLogForUser(id, req.userId);
  }

  res.json({ removed: true });
}
