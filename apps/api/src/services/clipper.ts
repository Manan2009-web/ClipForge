import { createFfmpegCommand } from "../lib/ffmpeg.js";
import type { JobSettings } from "../schemas/job.js";

export function getTargetDimensions(
  aspectRatio: JobSettings["aspectRatio"],
  quality: JobSettings["quality"],
): { width: number; height: number } {
  const high = quality === "1080p";
  switch (aspectRatio) {
    case "1:1":
      return high ? { width: 1080, height: 1080 } : { width: 720, height: 720 };
    case "4:5":
      return high ? { width: 1080, height: 1350 } : { width: 720, height: 900 };
    case "9:16":
    default:
      return high ? { width: 1080, height: 1920 } : { width: 720, height: 1280 };
  }
}

/**
 * Escapes a filesystem path for FFmpeg's libass filter on both Windows and Linux.
 */
function escapeFilterPath(filePath: string): string {
  return filePath
    .replace(/\\/g, "/")
    .replace(/:/g, "\\:")
    .replace(/'/g, "\\'");
}

/**
 * Cuts, crops without letterboxing, optionally burns .ass subtitles, and exports H.264 MP4 + thumbnail JPEG.
 */
export async function renderClip(options: {
  sourcePath: string;
  outputPath: string;
  thumbnailPath: string;
  startS: number;
  endS: number;
  aspectRatio: JobSettings["aspectRatio"];
  quality: JobSettings["quality"];
  assSubtitlePath?: string | null;
}): Promise<void> {
  const { width, height } = getTargetDimensions(options.aspectRatio, options.quality);
  const duration = Math.max(1, options.endS - options.startS);

  const filters = [
    `scale=${width}:${height}:force_original_aspect_ratio=increase`,
    `crop=${width}:${height}`,
    "setsar=1",
  ];

  if (options.assSubtitlePath) {
    filters.push(`ass='${escapeFilterPath(options.assSubtitlePath)}'`);
  }

  await new Promise<void>((resolve, reject) => {
    createFfmpegCommand(options.sourcePath)
      .setStartTime(options.startS)
      .setDuration(duration)
      .videoFilters(filters)
      .videoCodec("libx264")
      .audioCodec("aac")
      .outputOptions([
        "-preset",
        "veryfast",
        "-crf",
        options.quality === "1080p" ? "20" : "23",
        "-pix_fmt",
        "yuv420p",
        "-movflags",
        "+faststart",
        "-b:a",
        "128k",
      ])
      .on("end", () => resolve())
      .on("error", (err: Error) => reject(err))
      .save(options.outputPath);
  });

  // Extract thumbnail frame from the middle of the rendered clip
  await new Promise<void>((resolve) => {
    createFfmpegCommand(options.outputPath)
      .seekInput(Math.min(1, duration / 2))
      .frames(1)
      .outputOptions(["-q:v", "3"])
      .on("end", () => resolve())
      .on("error", () => resolve()) // thumbnail failure shouldn't fail the clip
      .save(options.thumbnailPath);
  });
}
