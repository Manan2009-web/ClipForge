import type { Response } from "express";
import { z } from "zod";
import type { AuthenticatedRequest } from "../middleware/auth.js";
import { AppError, requireParam } from "../middleware/error.js";
import {
  createAutomationRule,
  deleteAutomationRuleForUser,
  getAutomationRuleForUser,
  listAutomationRulesForUser,
  updateAutomationRule,
} from "../repositories/automationRepository.js";
import {
  automationActionConfigSchema,
  createAutomationRuleSchema,
  fetchLatestChannelVideoUrl,
  triggerAutomationForUrl,
} from "../services/automations.js";
import { validateYoutubeChannelUrl } from "../services/youtubeUrl.js";

const updateRuleSchema = z.object({
  name: z.string().min(2).max(80).optional(),
  enabled: z.boolean().optional(),
  daily_limit: z.coerce.number().int().min(1).max(30).optional(),
});

const runRuleSchema = z.object({
  url: z.string().optional(),
});

export async function listAutomationsHandler(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const rules = await listAutomationRulesForUser(req.userId);
  res.json({ rules });
}

export async function createAutomationHandler(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const body = createAutomationRuleSchema.parse(req.body);

  let normalizedChannelUrl: string | undefined;
  if (body.trigger_type === "channel_new_video") {
    if (!body.trigger_config.channelUrl) {
      throw new AppError(400, "A YouTube channel URL is required for channel rules.");
    }
    normalizedChannelUrl = validateYoutubeChannelUrl(body.trigger_config.channelUrl);
  }

  const rule = await createAutomationRule({
    userId: req.userId,
    name: body.name,
    triggerType: body.trigger_type,
    triggerConfig: normalizedChannelUrl ? { channelUrl: normalizedChannelUrl } : {},
    actionConfig: body.action_config as unknown as Record<string, unknown>,
    enabled: body.enabled,
    dailyLimit: body.daily_limit,
    rightsConfirmed: body.rights_confirmed,
  });

  res.status(201).json({ rule });
}

export async function updateAutomationHandler(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const id = requireParam(req, "id");

  const existing = await getAutomationRuleForUser(id, req.userId);
  if (!existing) throw new AppError(404, "Automation rule not found");

  const body = updateRuleSchema.parse(req.body);
  const updated = await updateAutomationRule(id, req.userId, {
    ...(body.name !== undefined ? { name: body.name } : {}),
    ...(body.enabled !== undefined ? { enabled: body.enabled } : {}),
    ...(body.daily_limit !== undefined ? { daily_limit: body.daily_limit } : {}),
  });

  res.json({ rule: updated });
}

export async function runAutomationHandler(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const id = requireParam(req, "id");

  const rule = await getAutomationRuleForUser(id, req.userId);
  if (!rule) throw new AppError(404, "Automation rule not found");
  if (!rule.rights_confirmed) {
    throw new AppError(400, "This rule does not have content rights confirmed.");
  }

  const body = runRuleSchema.parse(req.body);
  const action = automationActionConfigSchema.parse(rule.action_config);

  let targetUrl = body.url?.trim() ?? "";

  if (rule.trigger_type === "channel_new_video" && !targetUrl) {
    const cfg = (rule.trigger_config ?? {}) as { channelUrl?: string };
    if (!cfg.channelUrl) {
      throw new AppError(400, "Rule is missing a channel URL.");
    }
    const latest = await fetchLatestChannelVideoUrl(cfg.channelUrl);
    if (!latest) {
      throw new AppError(
        404,
        "Could not resolve a recent video from that channel's RSS feed.",
        "CHANNEL_FEED_EMPTY",
      );
    }
    targetUrl = latest.videoUrl;
  }

  if (!targetUrl) {
    throw new AppError(400, "Provide a YouTube URL to run this rule.");
  }

  const jobId = await triggerAutomationForUrl({
    ruleId: rule.id,
    userId: req.userId,
    videoUrl: targetUrl,
    settings: action.settings,
    rightsConfirmed: rule.rights_confirmed,
  });

  res.status(201).json({ jobId });
}

export async function deleteAutomationHandler(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const id = requireParam(req, "id");

  const existing = await getAutomationRuleForUser(id, req.userId);
  if (!existing) throw new AppError(404, "Automation rule not found");

  await deleteAutomationRuleForUser(id, req.userId);
  res.json({ deleted: true });
}
