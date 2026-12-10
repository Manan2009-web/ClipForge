import "dotenv/config";
import express from "express";
import helmet from "helmet";
import cors from "cors";
import { pinoHttp } from "pino-http";
import { resolve, existsSync, getYtdlpPath } from "./compat.js";
import ffmpegPath from "ffmpeg-static";

import { env, isFirebaseConfigured } from "./lib/env.js";
import { logger } from "./lib/logger.js";
import { testFirebaseConnection } from "./lib/firebase.js";
import { startWorkers, stopWorkers } from "./jobs/workerRunner.js";
import { healthRouter } from "./routes/health.js";
import { jobsRouter } from "./routes/jobs.js";
import { clipsRouter } from "./routes/clips.js";
import { publishRouter } from "./routes/publish.js";
import { automationsRouter } from "./routes/automations.js";
import { mediaRouter } from "./routes/media.js";
import { generalLimiter } from "./middleware/rateLimit.js";
import { errorHandler } from "./middleware/error.js";

const app = express();
app.set("trust proxy", 1);

const allowedOrigins = env.WEB_ORIGIN.split(",")
  .map((origin) => origin.trim().replace(/\/+$/, ""))
  .filter(Boolean);

// ── Security & parsing ─────────────────────────────────────────────────────
app.use(
  helmet({
    crossOriginEmbedderPolicy: false,
    crossOriginResourcePolicy: { policy: "cross-origin" }, // allow :5173 video/img playback from :4000
  }),
);
app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin) return callback(null, true);
      const normalized = origin.replace(/\/+$/, "");
      if (allowedOrigins.includes(normalized)) {
        return callback(null, true);
      }
      return callback(new Error(`Origin ${origin} not allowed by CORS`));
    },
    credentials: true,
  }),
);
app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true }));
app.use(pinoHttp({ logger }));
app.use(generalLimiter);

// ── Routes ─────────────────────────────────────────────────────────────────
app.use("/", healthRouter); // GET /health
app.use("/api", healthRouter); // GET /api/health
app.use("/api", jobsRouter);
app.use("/api", clipsRouter);
app.use("/api", publishRouter);
app.use("/api", automationsRouter);
app.use("/api", mediaRouter);

// 404 fallthrough
app.use((_req, res) => {
  res.status(404).json({ error: "Not found" });
});

// Central error handler (must be last)
app.use(errorHandler);

// ── Startup checklist ──────────────────────────────────────────────────────
async function startupChecklist(): Promise<void> {
  logger.info("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
  logger.info("  ClipForge API — startup checklist");
  logger.info("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");

  const fbConfigured = isFirebaseConfigured();
  logger.info(
    `  ${fbConfigured ? "✓" : "✗"} Firebase Admin credentials: ${fbConfigured ? "present" : "MISSING or placeholder"}`,
  );

  const optionalEnv = ["GEMINI_API_KEY", "GOOGLE_CLIENT_ID", "META_APP_ID", "TOKEN_ENCRYPTION_KEY"];
  for (const key of optionalEnv) {
    const raw = process.env[key]?.trim();
    const present = Boolean(raw && !raw.includes("your-"));
    logger.info(`  ${present ? "✓" : "○"} ${key}: ${present ? "present" : "not set"}`);
  }

  const fbStatus = await testFirebaseConnection();
  logger.info(`  ${fbStatus.firestore === "ok" ? "✓" : "✗"} Cloud Firestore: ${fbStatus.firestore}`);
  logger.info(
    `  ${fbStatus.storage.startsWith("ok") ? "✓" : "✗"} Clip Storage: ${fbStatus.storage}`,
  );

  const ffmpegBinary =
    typeof ffmpegPath === "string"
      ? ffmpegPath
      : ((ffmpegPath as unknown as { default?: string } | null)?.default ?? "");
  const ffmpegOk = Boolean(ffmpegBinary && existsSync(ffmpegBinary));
  logger.info(`  ${ffmpegOk ? "✓" : "✗"} ffmpeg-static: ${ffmpegOk ? ffmpegBinary : "not found"}`);

  const ytdlpPath = getYtdlpPath();
  const ytdlpOk = typeof ytdlpPath === "string" && existsSync(resolve(ytdlpPath));
  logger.info(`  ${ytdlpOk ? "✓" : "✗"} yt-dlp-exec: ${ytdlpOk ? ytdlpPath : "not found"}`);

  logger.info("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");

  if (fbStatus.firestore !== "ok") {
    logger.warn(
      "  ⚠ Firebase connection failed. Add FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, FIREBASE_PRIVATE_KEY (or FIREBASE_SERVICE_ACCOUNT_JSON) to apps/api/.env.",
    );
    logger.warn("  ⚠ Deploy rules and indexes from /firebase/ before running in production.");
  }

  if (env.RUN_EMBEDDED_WORKER === "true") {
    await startWorkers();
  } else {
    logger.info("Embedded worker disabled (RUN_EMBEDDED_WORKER=false); expecting external worker.");
  }
}

// ── Start ──────────────────────────────────────────────────────────────────
const port = env.PORT;
const server = app.listen(port, () => {
  logger.info(`ClipForge API listening on http://localhost:${port}`);
  void startupChecklist();
});

for (const sig of ["SIGTERM", "SIGINT"] as const) {
  process.on(sig, () => {
    logger.info({ sig }, "API shutting down gracefully...");
    stopWorkers();
    server.close(() => process.exit(0));
  });
}

export { app };
