import { env } from "../lib/env.js";
import { decryptTokenPair, encryptTokenPair, signOAuthState, verifyOAuthState } from "../lib/crypto.js";
import { AppError } from "../middleware/error.js";
import {
  getConnectedAccountWithTokens,
  upsertConnectedAccount,
} from "../repositories/publishRepository.js";
import { readClipBytes } from "./uploader.js";

const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const YT_CHANNELS_URL = "https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true";
const YT_UPLOAD_URL =
  "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status";

function requireYoutubeOAuthConfig() {
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET || !env.GOOGLE_REDIRECT_URI) {
    throw new AppError(
      400,
      "YouTube OAuth is not configured. Set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, and GOOGLE_REDIRECT_URI in apps/api/.env.",
      "YOUTUBE_OAUTH_NOT_CONFIGURED",
    );
  }
  if (!env.TOKEN_ENCRYPTION_KEY) {
    throw new AppError(
      400,
      "TOKEN_ENCRYPTION_KEY is required in apps/api/.env to store OAuth tokens safely.",
      "ENCRYPTION_KEY_MISSING",
    );
  }
  return {
    clientId: env.GOOGLE_CLIENT_ID,
    clientSecret: env.GOOGLE_CLIENT_SECRET,
    redirectUri: env.GOOGLE_REDIRECT_URI,
  };
}

export function buildYoutubeAuthUrl(userId: string): string {
  const { clientId, redirectUri } = requireYoutubeOAuthConfig();
  const state = signOAuthState({ userId, provider: "youtube" });

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    access_type: "offline",
    prompt: "consent",
    scope: [
      "https://www.googleapis.com/auth/youtube.upload",
      "https://www.googleapis.com/auth/youtube.readonly",
    ].join(" "),
    state,
  });

  return `${GOOGLE_AUTH_URL}?${params.toString()}`;
}

export async function handleYoutubeOAuthCallback(code: string, state: string): Promise<void> {
  const { clientId, clientSecret, redirectUri } = requireYoutubeOAuthConfig();
  const { userId } = verifyOAuthState(state, "youtube");

  const tokenRes = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
    }),
  });

  const tokenJson = (await tokenRes.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    error_description?: string;
    error?: string;
  };

  if (!tokenRes.ok || !tokenJson.access_token) {
    throw new AppError(
      400,
      `Google OAuth failed: ${tokenJson.error_description ?? tokenJson.error ?? "token exchange rejected"}`,
      "YOUTUBE_OAUTH_FAILED",
    );
  }

  const channelRes = await fetch(YT_CHANNELS_URL, {
    headers: { Authorization: `Bearer ${tokenJson.access_token}` },
  });
  const channelJson = (await channelRes.json()) as {
    items?: Array<{ id: string; snippet?: { title?: string } }>;
    error?: { message?: string };
  };

  if (!channelRes.ok || !channelJson.items?.length) {
    throw new AppError(
      400,
      channelJson.error?.message ??
        "No YouTube channel found for this Google account. Create a YouTube channel first.",
      "YOUTUBE_NO_CHANNEL",
    );
  }

  const channel = channelJson.items[0];
  if (!channel) {
    throw new AppError(400, "No YouTube channel returned by Google.");
  }

  const encrypted = encryptTokenPair(tokenJson.access_token, tokenJson.refresh_token ?? null);
  const expiresAt = tokenJson.expires_in
    ? new Date(Date.now() + tokenJson.expires_in * 1000).toISOString()
    : null;

  await upsertConnectedAccount({
    userId,
    provider: "youtube",
    channelId: channel.id,
    channelName: channel.snippet?.title ?? "YouTube Channel",
    encryptedAccessToken: encrypted.encryptedAccessToken,
    encryptedRefreshToken: encrypted.encryptedRefreshToken,
    tokenIv: encrypted.ivHex,
    tokenTag: encrypted.tagHex,
    expiresAt,
  });
}

async function getValidYoutubeAccessToken(userId: string): Promise<string> {
  const account = await getConnectedAccountWithTokens(userId, "youtube");
  if (!account) {
    throw new AppError(
      400,
      "No YouTube account connected. Connect YouTube in Settings first.",
      "YOUTUBE_NOT_CONNECTED",
    );
  }

  const tokens = decryptTokenPair(account);
  const isExpiring =
    account.expires_at !== null && new Date(account.expires_at).getTime() - Date.now() < 60_000;

  if (!isExpiring) {
    return tokens.accessToken;
  }

  if (!tokens.refreshToken) {
    throw new AppError(
      401,
      "YouTube access token expired and no refresh token was stored. Reconnect YouTube in Settings.",
      "YOUTUBE_REAUTH_REQUIRED",
    );
  }

  const { clientId, clientSecret } = requireYoutubeOAuthConfig();
  const refreshRes = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: tokens.refreshToken,
      grant_type: "refresh_token",
    }),
  });

  const refreshJson = (await refreshRes.json()) as {
    access_token?: string;
    expires_in?: number;
    error_description?: string;
  };

  if (!refreshRes.ok || !refreshJson.access_token) {
    throw new AppError(
      401,
      `YouTube token refresh failed: ${refreshJson.error_description ?? "reconnect your account in Settings."}`,
      "YOUTUBE_REFRESH_FAILED",
    );
  }

  const encrypted = encryptTokenPair(refreshJson.access_token, tokens.refreshToken);
  await upsertConnectedAccount({
    userId,
    provider: "youtube",
    channelId: account.channel_id,
    channelName: account.channel_name,
    encryptedAccessToken: encrypted.encryptedAccessToken,
    encryptedRefreshToken: encrypted.encryptedRefreshToken,
    tokenIv: encrypted.ivHex,
    tokenTag: encrypted.tagHex,
    expiresAt: refreshJson.expires_in
      ? new Date(Date.now() + refreshJson.expires_in * 1000).toISOString()
      : null,
  });

  return refreshJson.access_token;
}

export async function publishClipToYoutube(options: {
  userId: string;
  storagePath: string;
  title: string;
  description: string;
  hashtags: string[];
  privacyStatus: "public" | "unlisted" | "private";
}): Promise<{
  videoId: string;
  videoUrl: string;
  effectivePrivacy: "public" | "unlisted" | "private";
  warning?: string;
}> {
  const accessToken = await getValidYoutubeAccessToken(options.userId);
  const videoBuffer = await readClipBytes(options.storagePath);
  if (!videoBuffer) {
    throw new AppError(404, "Clip video file was not found in Storage.", "CLIP_MISSING");
  }

  const tags = options.hashtags.slice(0, 12).map((h) => h.replace(/^#/, ""));
  if (!tags.some((t) => t.toLowerCase() === "shorts")) {
    tags.unshift("Shorts");
  }

  const descriptionWithShorts = options.description.includes("#Shorts")
    ? options.description
    : `${options.description}\n\n#Shorts ${tags.map((t) => `#${t}`).join(" ")}`.trim();

  // Initiate resumable upload session
  const initRes = await fetch(YT_UPLOAD_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json; charset=UTF-8",
      "X-Upload-Content-Length": String(videoBuffer.length),
      "X-Upload-Content-Type": "video/mp4",
    },
    body: JSON.stringify({
      snippet: {
        title: options.title.slice(0, 100),
        description: descriptionWithShorts.slice(0, 5000),
        tags,
        categoryId: "22",
      },
      status: {
        privacyStatus: options.privacyStatus,
        selfDeclaredMadeForKids: false,
      },
    }),
  });

  if (!initRes.ok) {
    const errBody = await initRes.text();
    throw new AppError(
      400,
      `YouTube rejected upload initialization: ${errBody.slice(0, 280)}`,
      "YOUTUBE_UPLOAD_INIT_FAILED",
    );
  }

  const uploadLocation = initRes.headers.get("location");
  if (!uploadLocation) {
    throw new AppError(502, "YouTube did not return a resumable upload URL.");
  }

  const uploadRes = await fetch(uploadLocation, {
    method: "PUT",
    headers: {
      "Content-Length": String(videoBuffer.length),
      "Content-Type": "video/mp4",
    },
    body: videoBuffer,
  });

  const uploadJson = (await uploadRes.json()) as {
    id?: string;
    status?: { privacyStatus?: "public" | "unlisted" | "private" };
    error?: { message?: string; errors?: Array<{ reason?: string }> };
  };

  if (!uploadRes.ok || !uploadJson.id) {
    const reason = uploadJson.error?.errors?.[0]?.reason;
    const rawMsg = uploadJson.error?.message ?? "YouTube upload failed";
    if (reason === "quotaExceeded") {
      throw new AppError(
        429,
        "YouTube Data API daily upload quota exceeded. Try again tomorrow or request higher quota in Google Cloud Console.",
        "YOUTUBE_QUOTA_EXCEEDED",
      );
    }
    throw new AppError(400, `YouTube upload failed: ${rawMsg}`, "YOUTUBE_UPLOAD_FAILED");
  }

  const effectivePrivacy = uploadJson.status?.privacyStatus ?? options.privacyStatus;
  const warning =
    options.privacyStatus !== "private" && effectivePrivacy === "private"
      ? "Google uploaded this video as Private because your Google Cloud OAuth app has not completed YouTube API audit verification yet."
      : undefined;

  return {
    videoId: uploadJson.id,
    videoUrl: `https://youtube.com/shorts/${uploadJson.id}`,
    effectivePrivacy,
    ...(warning ? { warning } : {}),
  };
}
