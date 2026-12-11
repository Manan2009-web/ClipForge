import { execFile, spawn } from "child_process";
import { existsSync } from "fs";
import { readdir, writeFile, rm } from "fs/promises";
import { join } from "path";
import { promisify } from "util";
import { getYtdlpPath } from "../compat.js";
import { env } from "../lib/env.js";
import { getFfmpegBinary } from "../lib/ffmpeg.js";
import { logger } from "../lib/logger.js";
import { AppError } from "../middleware/error.js";
import type { VideoMetadata } from "../schemas/job.js";
import { validateAndNormalizeYoutubeUrl } from "./youtubeUrl.js";

const execFileAsync = promisify(execFile);

interface YtDlpRawMeta {
  id?: string;
  title?: string;
  uploader?: string;
  channel?: string;
  channel_id?: string;
  channel_url?: string;
  uploader_url?: string;
  thumbnail?: string;
  duration?: number;
  is_live?: boolean;
  was_live?: boolean;
  live_status?: string;
  upload_date?: string;
}

function resolveYtdlpBinary(): string {
  const bin = getYtdlpPath();
  if (!bin || !existsSync(bin)) {
    throw new AppError(
      500,
      "yt-dlp binary is missing. Re-run npm install or yt-dlp-exec postinstall.",
      "YTDLP_MISSING",
    );
  }
  return bin;
}

/**
 * Resolves YTDLP_COOKIES to a cookies file path.
 * Supports either a filesystem path or raw Netscape cookies text pasted into env.
 */
async function prepareCookiesArgs(workDir: string): Promise<{
  args: string[];
  cleanupFile: string | null;
}> {
  const raw = env.YTDLP_COOKIES?.trim();
  if (!raw) return { args: [], cleanupFile: null };

  if (!raw.includes("\n") && existsSync(raw)) {
    return { args: ["--cookies", raw], cleanupFile: null };
  }

  const cookiePath = join(workDir, "cookies.txt");
  await writeFile(cookiePath, raw, { mode: 0o600 });
  return { args: ["--cookies", cookiePath], cleanupFile: cookiePath };
}

/**
 * Uses Node.js as yt-dlp's JS challenge runtime (Deno is not installed on Render/Node hosts)
 * and prefers non-web YouTube player clients that resist datacenter IP blocks.
 */
function buildYoutubeExtractorArgs(hasCookies: boolean): string[] {
  const clients = hasCookies ? "tv,web" : "android_vr,tv,web";
  return ["--js-runtimes", "node", "--extractor-args", `youtube:player_client=${clients}`];
}

function mapYtDlpError(err: unknown): AppError {
  const rawMsg =
    err instanceof Error
      ? `${err.message} ${(err as { stderr?: string }).stderr ?? ""}`
      : String(err);

  if (
    rawMsg.includes("Sign in to confirm") ||
    rawMsg.includes("confirm you’re not a bot") ||
    rawMsg.includes("Failed to extract any player response")
  ) {
    return new AppError(
      502,
      "YouTube blocked or challenged this server IP. Set YTDLP_COOKIES in apps/api/.env (or Render Environment) with exported YouTube Netscape cookies, or test locally.",
      "YOUTUBE_BOT_BLOCKED",
    );
  }
  if (rawMsg.includes("Private video") || rawMsg.includes("This video is private")) {
    return new AppError(400, "This YouTube video is private and cannot be accessed.", "VIDEO_PRIVATE");
  }
  if (rawMsg.includes("Video unavailable") || rawMsg.includes("members-only")) {
    return new AppError(
      400,
      "This video is unavailable, region-locked, or members-only.",
      "VIDEO_UNAVAILABLE",
    );
  }

  return new AppError(
    502,
    `Failed to read YouTube video with yt-dlp: ${rawMsg.slice(0, 240)}`,
    "YTDLP_ERROR",
  );
}

/**
 * Fetches video metadata without downloading the media file.
 */
export async function fetchVideoMetadata(rawUrl: string): Promise<VideoMetadata> {
  const { normalizedUrl, videoId } = validateAndNormalizeYoutubeUrl(rawUrl);
  const ytdlpBin = resolveYtdlpBinary();

  const tempCookieDir = join(process.cwd(), ".tmp-cookies");
  let cleanupFile: string | null = null;
  let cookieArgs: string[] = [];

  try {
    if (env.YTDLP_COOKIES) {
      const { mkdirSync } = await import("fs");
      mkdirSync(tempCookieDir, { recursive: true });
      const prepared = await prepareCookiesArgs(tempCookieDir);
      cookieArgs = prepared.args;
      cleanupFile = prepared.cleanupFile;
    }

    const args = [
      normalizedUrl,
      "--dump-json",
      "--no-playlist",
      "--skip-download",
      "--no-warnings",
      ...buildYoutubeExtractorArgs(cookieArgs.length > 0),
      ...cookieArgs,
    ];

    const { stdout } = await execFileAsync(ytdlpBin, args, {
      timeout: 30_000,
      maxBuffer: 10 * 1024 * 1024,
    });

    const firstJsonLine = stdout
      .split(/\r?\n/)
      .find((line) => line.trim().startsWith("{"));
    if (!firstJsonLine) {
      throw new Error("yt-dlp did not return JSON metadata.");
    }

    const meta = JSON.parse(firstJsonLine) as YtDlpRawMeta;
    const isLive = Boolean(meta.is_live) || meta.live_status === "is_live";

    return {
      videoId: meta.id ?? videoId,
      normalizedUrl,
      title: meta.title ?? "Untitled YouTube Video",
      channel: meta.channel ?? meta.uploader ?? "Unknown channel",
      channelId: meta.channel_id ?? null,
      channelUrl: meta.channel_url ?? meta.uploader_url ?? null,
      thumbnail: meta.thumbnail ?? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
      durationS: typeof meta.duration === "number" ? Math.round(meta.duration) : 0,
      isLive,
      wasLive: Boolean(meta.was_live),
      uploadDate: meta.upload_date ?? null,
    };
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw mapYtDlpError(err);
  } finally {
    if (cleanupFile) {
      await rm(cleanupFile, { force: true }).catch(() => undefined);
    }
  }
}

export interface DownloadResult {
  videoPath: string;
  subtitlePath: string | null;
}

/**
 * Downloads a YouTube VOD (plus English/auto subtitles if available) or captures a live stream
 * for the requested number of minutes (capture-then-clip).
 */
export async function downloadYoutubeSource(
  url: string,
  workDir: string,
  options: {
    isLive: boolean;
    liveCapture?: { mode: "last_minutes" | "record_minutes"; minutes: number };
    subtitleLanguage?: string;
    onProgress?: (pct: number) => void;
  },
): Promise<DownloadResult> {
  const ytdlpBin = resolveYtdlpBinary();
  const ffmpegBin = getFfmpegBinary();
  const outputTemplate = join(workDir, "source.%(ext)s");
  const { args: cookieArgs, cleanupFile } = await prepareCookiesArgs(workDir);

  try {
    if (options.isLive || options.liveCapture) {
      const minutes = options.liveCapture?.minutes ?? 5;
      const captureSeconds = Math.min(Math.max(minutes, 1), 30) * 60;
      const liveOutputPath = join(workDir, "source.mp4");

      await captureLiveStream(
        ytdlpBin,
        ffmpegBin,
        url,
        liveOutputPath,
        captureSeconds,
        options.liveCapture?.mode ?? "record_minutes",
        cookieArgs,
        options.onProgress,
      );

      return { videoPath: liveOutputPath, subtitlePath: null };
    }

    const args = [
      url,
      "--no-playlist",
      "--ffmpeg-location",
      ffmpegBin,
      "-f",
      "bv*[height<=1080][ext=mp4]+ba[ext=m4a]/b[height<=1080][ext=mp4]/bv*[height<=1080]+ba/b",
      "--merge-output-format",
      "mp4",
      "--write-subs",
      "--write-auto-subs",
      "--sub-langs",
      "en.*,en",
      "--convert-subs",
      "srt",
      "--no-warnings",
      "--newline",
      ...buildYoutubeExtractorArgs(cookieArgs.length > 0),
      "-o",
      outputTemplate,
      ...cookieArgs,
    ];

    await runProcessWithProgress(ytdlpBin, args, 20 * 60 * 1000, (line) => {
      const match = line.match(/\[download\]\s+(\d+(?:\.\d+)?)%/);
      if (match?.[1] && options.onProgress) {
        options.onProgress(Math.min(100, Number(match[1])));
      }
    });

    const files = await readdir(workDir);
    const videoFile = files.find((f) => f.startsWith("source.") && (f.endsWith(".mp4") || f.endsWith(".mkv") || f.endsWith(".webm")));
    if (!videoFile) {
      throw new AppError(500, "yt-dlp finished without producing a video file.", "DOWNLOAD_EMPTY");
    }

    const subtitleFile = files.find((f) => f.startsWith("source.") && (f.endsWith(".srt") || f.endsWith(".vtt"))) ?? null;

    return {
      videoPath: join(workDir, videoFile),
      subtitlePath: subtitleFile ? join(workDir, subtitleFile) : null,
    };
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw mapYtDlpError(err);
  } finally {
    if (cleanupFile) {
      await rm(cleanupFile, { force: true }).catch(() => undefined);
    }
  }
}

async function captureLiveStream(
  ytdlpBin: string,
  ffmpegBin: string,
  url: string,
  outputPath: string,
  captureSeconds: number,
  mode: "last_minutes" | "record_minutes",
  cookieArgs: string[],
  onProgress?: (pct: number) => void,
): Promise<void> {
  // Resolve stream URL via yt-dlp -g so ffmpeg can record cleanly for exactly captureSeconds
  const resolveArgs = [
    url,
    "--no-playlist",
    "-f",
    "b[height<=1080]/best",
    "-g",
    "--no-warnings",
    ...buildYoutubeExtractorArgs(cookieArgs.length > 0),
    ...cookieArgs,
  ];
  if (mode === "last_minutes") {
    resolveArgs.push("--live-from-start");
  }

  let streamUrl = "";
  try {
    const { stdout } = await execFileAsync(ytdlpBin, resolveArgs, { timeout: 30_000 });
    streamUrl = stdout.split(/\r?\n/).find((l) => l.startsWith("http"))?.trim() ?? "";
  } catch {
    streamUrl = "";
  }

  if (streamUrl) {
    const ffmpegArgs = [
      "-y",
      "-i",
      streamUrl,
      "-t",
      String(captureSeconds),
      "-c:v",
      "libx264",
      "-preset",
      "veryfast",
      "-crf",
      "23",
      "-c:a",
      "aac",
      "-movflags",
      "+faststart",
      outputPath,
    ];

    logger.info({ captureSeconds, mode }, "Recording live stream segment via ffmpeg");
    await runProcessWithProgress(ffmpegBin, ffmpegArgs, (captureSeconds + 120) * 1000, (line) => {
      const timeMatch = line.match(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/);
      if (timeMatch && onProgress) {
        const secs =
          Number(timeMatch[1]) * 3600 + Number(timeMatch[2]) * 60 + Number(timeMatch[3]);
        onProgress(Math.min(100, Math.round((secs / captureSeconds) * 100)));
      }
    });
    return;
  }

  // Fallback: run yt-dlp directly and stop cleanly after captureSeconds
  const fallbackArgs = [
    url,
    "--no-playlist",
    "--ffmpeg-location",
    ffmpegBin,
    "--hls-use-mpegts",
    ...buildYoutubeExtractorArgs(cookieArgs.length > 0),
    "-o",
    outputPath,
    ...cookieArgs,
  ];

  await new Promise<void>((resolvePromise, rejectPromise) => {
    const child = spawn(ytdlpBin, fallbackArgs, { stdio: ["ignore", "pipe", "pipe"] });
    const timer = setTimeout(() => {
      child.kill("SIGINT");
    }, captureSeconds * 1000);

    let stderr = "";
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
    });

    child.on("close", (code) => {
      clearTimeout(timer);
      if (existsSync(outputPath)) {
        resolvePromise();
      } else {
        rejectPromise(new Error(`Live capture failed (exit ${code ?? -1}): ${stderr.slice(-300)}`));
      }
    });
    child.on("error", (err) => {
      clearTimeout(timer);
      rejectPromise(err);
    });
  });
}

async function runProcessWithProgress(
  binary: string,
  args: string[],
  timeoutMs: number,
  onLine?: (line: string) => void,
): Promise<void> {
  await new Promise<void>((resolvePromise, rejectPromise) => {
    const child = spawn(binary, args, { stdio: ["ignore", "pipe", "pipe"] });
    let stderr = "";

    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      rejectPromise(new AppError(504, "Video download timed out.", "DOWNLOAD_TIMEOUT"));
    }, timeoutMs);

    const handleChunk = (chunk: Buffer) => {
      const text = chunk.toString();
      stderr += text;
      if (stderr.length > 8000) stderr = stderr.slice(-8000);
      if (onLine) {
        for (const line of text.split(/\r?\n/)) {
          onLine(line);
        }
      }
    };

    child.stdout.on("data", handleChunk);
    child.stderr.on("data", handleChunk);

    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) {
        resolvePromise();
      } else {
        rejectPromise(new Error(`Process exited with code ${code ?? -1}: ${stderr.slice(-500)}`));
      }
    });

    child.on("error", (err) => {
      clearTimeout(timer);
      rejectPromise(err);
    });
  });
}
