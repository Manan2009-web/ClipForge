import { existsSync } from "fs";
import ffmpeg from "fluent-ffmpeg";
import ffmpegStatic from "ffmpeg-static";

/**
 * Resolves the bundled ffmpeg-static binary path safely across ESM/CJS builds.
 */
export function getFfmpegBinary(): string {
  const candidate =
    typeof ffmpegStatic === "string"
      ? ffmpegStatic
      : ((ffmpegStatic as unknown as { default?: string } | null)?.default ?? "");

  if (!candidate || !existsSync(candidate)) {
    throw new Error("ffmpeg-static binary was not found on disk.");
  }

  return candidate;
}

/**
 * Configures fluent-ffmpeg with the bundled ffmpeg-static binary.
 */
export function createFfmpegCommand(inputPath?: string): ffmpeg.FfmpegCommand {
  const binary = getFfmpegBinary();
  ffmpeg.setFfmpegPath(binary);
  return inputPath ? ffmpeg(inputPath) : ffmpeg();
}
