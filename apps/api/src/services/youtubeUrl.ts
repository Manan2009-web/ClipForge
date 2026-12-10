import { AppError } from "../middleware/error.js";

const ALLOWED_YOUTUBE_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "music.youtube.com",
  "youtu.be",
]);

/**
 * Validates that a URL is a legitimate public YouTube video, live stream, or Shorts link.
 * Rejects non-HTTP(S), non-YouTube domains, playlists-only URLs, and suspicious inputs.
 */
export function validateAndNormalizeYoutubeUrl(rawUrl: string): {
  normalizedUrl: string;
  videoId: string;
  isShortsUrl: boolean;
  isLiveUrl: boolean;
} {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new AppError(400, "Enter a valid URL starting with https://", "INVALID_URL");
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new AppError(400, "Only HTTP/HTTPS YouTube links are supported.", "INVALID_PROTOCOL");
  }

  const hostname = parsed.hostname.toLowerCase();
  if (!ALLOWED_YOUTUBE_HOSTS.has(hostname)) {
    throw new AppError(
      400,
      "Only YouTube URLs (youtube.com or youtu.be) are supported.",
      "UNSUPPORTED_HOST",
    );
  }

  let videoId: string | null = null;
  let isShortsUrl = false;
  let isLiveUrl = false;

  if (hostname === "youtu.be") {
    const seg = parsed.pathname.split("/").filter(Boolean)[0];
    if (seg) videoId = seg;
  } else {
    const pathParts = parsed.pathname.split("/").filter(Boolean);
    if (pathParts[0] === "watch" || parsed.searchParams.has("v")) {
      videoId = parsed.searchParams.get("v");
    } else if (pathParts[0] === "shorts" && pathParts[1]) {
      videoId = pathParts[1];
      isShortsUrl = true;
    } else if (pathParts[0] === "live" && pathParts[1]) {
      videoId = pathParts[1];
      isLiveUrl = true;
    } else if (pathParts[0] === "embed" && pathParts[1]) {
      videoId = pathParts[1];
    }
  }

  if (!videoId || !/^[a-zA-Z0-9_-]{6,20}$/.test(videoId)) {
    throw new AppError(
      400,
      "Could not find a valid YouTube video ID in that link. Paste a watch, live, or youtu.be URL.",
      "INVALID_VIDEO_ID",
    );
  }

  return {
    normalizedUrl: `https://www.youtube.com/watch?v=${videoId}`,
    videoId,
    isShortsUrl,
    isLiveUrl,
  };
}

/**
 * Validates a YouTube channel URL for automation rules (e.g., /@handle, /channel/UC..., /c/...).
 */
export function validateYoutubeChannelUrl(rawUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new AppError(400, "Enter a valid YouTube channel URL.", "INVALID_URL");
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new AppError(400, "Only HTTP/HTTPS YouTube URLs are supported.", "INVALID_PROTOCOL");
  }

  const hostname = parsed.hostname.toLowerCase();
  if (!ALLOWED_YOUTUBE_HOSTS.has(hostname) || hostname === "youtu.be") {
    throw new AppError(400, "Enter a youtube.com channel URL.", "UNSUPPORTED_HOST");
  }

  const parts = parsed.pathname.split("/").filter(Boolean);
  if (
    parts.length === 0 ||
    (!parts[0]?.startsWith("@") &&
      parts[0] !== "channel" &&
      parts[0] !== "c" &&
      parts[0] !== "user")
  ) {
    throw new AppError(
      400,
      "Use a YouTube channel URL like https://www.youtube.com/@handle or /channel/UC...",
      "INVALID_CHANNEL_URL",
    );
  }

  return `https://www.youtube.com/${parts.slice(0, 2).join("/")}`;
}
