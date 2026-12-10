import { Router } from "express";
import type { Request, Response } from "express";
import { testFirebaseConnection } from "../lib/firebase.js";
import { env } from "../lib/env.js";
import ffmpegPath from "ffmpeg-static";
import { resolve, existsSync, getYtdlpPath } from "../compat.js";

export const healthRouter = Router();

healthRouter.get("/health", (_req: Request, res: Response): void => {
  void (async () => {
    const firebaseStatus = await testFirebaseConnection();

    const ffmpegBinary =
      typeof ffmpegPath === "string"
        ? ffmpegPath
        : ((ffmpegPath as unknown as { default?: string } | null)?.default ?? "");
    const ffmpegOk = Boolean(ffmpegBinary && existsSync(ffmpegBinary));

    const ytdlpPath = getYtdlpPath();
    const ytdlpOk = typeof ytdlpPath === "string" && existsSync(resolve(ytdlpPath));

    const checks = {
      firestore: firebaseStatus.firestore,
      firebase_storage: firebaseStatus.storage,
      ffmpeg: ffmpegOk ? "ok" : "not found",
      ytdlp: ytdlpOk ? "ok" : "not found",
      gemini: env.GEMINI_API_KEY ? "key present" : "key missing",
      youtube_oauth: env.GOOGLE_CLIENT_ID ? "configured" : "not configured (Phase 5)",
      meta_oauth: env.META_APP_ID ? "configured" : "not configured (Phase 5)",
    };

    const allCriticalOk =
      firebaseStatus.firestore === "ok" &&
      firebaseStatus.storage.startsWith("ok") &&
      ffmpegOk &&
      ytdlpOk;

    res.status(allCriticalOk ? 200 : 503).json({
      status: allCriticalOk ? "ok" : "degraded",
      version: "1.0.0",
      checks,
      timestamp: new Date().toISOString(),
    });
  })();
});
