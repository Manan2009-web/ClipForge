import { env } from "../lib/env.js";
import { decryptTokenPair, encryptTokenPair, signOAuthState, verifyOAuthState } from "../lib/crypto.js";
import { AppError } from "../middleware/error.js";
import {
  getConnectedAccountWithTokens,
  upsertConnectedAccount,
} from "../repositories/publishRepository.js";
import { getSignedClipUrl } from "./uploader.js";

const META_AUTH_URL = "https://www.facebook.com/v21.0/dialog/oauth";
const META_GRAPH_BASE = "https://graph.facebook.com/v21.0";

function requireMetaOAuthConfig() {
  if (!env.META_APP_ID || !env.META_APP_SECRET || !env.META_REDIRECT_URI) {
    throw new AppError(
      400,
      "Instagram / Meta OAuth is not configured. Set META_APP_ID, META_APP_SECRET, and META_REDIRECT_URI in apps/api/.env.",
      "META_OAUTH_NOT_CONFIGURED",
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
    appId: env.META_APP_ID,
    appSecret: env.META_APP_SECRET,
    redirectUri: env.META_REDIRECT_URI,
  };
}

export function buildInstagramAuthUrl(userId: string): string {
  const { appId, redirectUri } = requireMetaOAuthConfig();
  const state = signOAuthState({ userId, provider: "instagram" });

  const params = new URLSearchParams({
    client_id: appId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: [
      "instagram_basic",
      "instagram_content_publish",
      "pages_show_list",
      "pages_read_engagement",
    ].join(","),
    state,
  });

  return `${META_AUTH_URL}?${params.toString()}`;
}

export async function handleInstagramOAuthCallback(code: string, state: string): Promise<void> {
  const { appId, appSecret, redirectUri } = requireMetaOAuthConfig();
  const { userId } = verifyOAuthState(state, "instagram");

  const tokenParams = new URLSearchParams({
    client_id: appId,
    client_secret: appSecret,
    redirect_uri: redirectUri,
    code,
  });
  const tokenRes = await fetch(`${META_GRAPH_BASE}/oauth/access_token?${tokenParams.toString()}`);
  const tokenJson = (await tokenRes.json()) as {
    access_token?: string;
    expires_in?: number;
    error?: { message?: string };
  };

  if (!tokenRes.ok || !tokenJson.access_token) {
    throw new AppError(
      400,
      `Meta OAuth failed: ${tokenJson.error?.message ?? "token exchange rejected"}`,
      "META_OAUTH_FAILED",
    );
  }

  // Exchange for long-lived user token (~60 days)
  const longParams = new URLSearchParams({
    grant_type: "fb_exchange_token",
    client_id: appId,
    client_secret: appSecret,
    fb_exchange_token: tokenJson.access_token,
  });
  const longRes = await fetch(`${META_GRAPH_BASE}/oauth/access_token?${longParams.toString()}`);
  const longJson = (await longRes.json()) as { access_token?: string; expires_in?: number };
  const activeToken = longJson.access_token ?? tokenJson.access_token;
  const expiresIn = longJson.expires_in ?? tokenJson.expires_in ?? 3600;

  // Locate linked Instagram Business / Creator account via Facebook Pages
  const pagesRes = await fetch(
    `${META_GRAPH_BASE}/me/accounts?fields=id,name,instagram_business_account{id,username}&access_token=${encodeURIComponent(activeToken)}`,
  );
  const pagesJson = (await pagesRes.json()) as {
    data?: Array<{
      id: string;
      name: string;
      instagram_business_account?: { id: string; username?: string };
    }>;
    error?: { message?: string };
  };

  if (!pagesRes.ok) {
    throw new AppError(
      400,
      `Meta Graph API error: ${pagesJson.error?.message ?? "failed to list Facebook pages"}`,
      "META_PAGES_ERROR",
    );
  }

  const linked = pagesJson.data?.find((p) => p.instagram_business_account?.id);
  const igAccount = linked?.instagram_business_account;
  if (!igAccount) {
    throw new AppError(
      400,
      "No Instagram Professional (Business or Creator) account found linked to your Facebook Pages. Switch your Instagram account to Professional and link it to a Facebook Page, then retry.",
      "INSTAGRAM_PROFESSIONAL_REQUIRED",
    );
  }

  const encrypted = encryptTokenPair(activeToken, null);
  await upsertConnectedAccount({
    userId,
    provider: "instagram",
    channelId: igAccount.id,
    channelName: igAccount.username ? `@${igAccount.username}` : linked?.name ?? "Instagram",
    encryptedAccessToken: encrypted.encryptedAccessToken,
    encryptedRefreshToken: null,
    tokenIv: encrypted.ivHex,
    tokenTag: encrypted.tagHex,
    expiresAt: new Date(Date.now() + expiresIn * 1000).toISOString(),
  });
}

export async function publishClipToInstagram(options: {
  userId: string;
  storagePath: string;
  caption: string;
}): Promise<{ mediaId: string; permalink: string | null }> {
  const account = await getConnectedAccountWithTokens(options.userId, "instagram");
  if (!account) {
    throw new AppError(
      400,
      "No Instagram account connected. Connect an Instagram Business/Creator account in Settings first.",
      "INSTAGRAM_NOT_CONNECTED",
    );
  }

  if (account.expires_at && new Date(account.expires_at).getTime() < Date.now()) {
    throw new AppError(
      401,
      "Instagram access token expired. Reconnect your account in Settings.",
      "INSTAGRAM_TOKEN_EXPIRED",
    );
  }

  const { accessToken } = decryptTokenPair(account);

  // Instagram Graph API fetches the video from a publicly reachable HTTPS URL — use a signed Storage URL
  const signedVideoUrl = await getSignedClipUrl(options.storagePath, 3600);
  if (!signedVideoUrl) {
    throw new AppError(404, "Clip video file was not found in Storage.", "CLIP_MISSING");
  }
  if (!signedVideoUrl.startsWith("https://") || signedVideoUrl.includes("localhost")) {
    throw new AppError(
      400,
      "Instagram Graph API requires a publicly reachable HTTPS video URL. Enable Firebase Storage (Blaze plan) or deploy the API behind HTTPS (set PUBLIC_API_URL) to publish Instagram Reels.",
      "INSTAGRAM_PUBLIC_URL_REQUIRED",
    );
  }

  // Step 1: Create Reels media container
  const createRes = await fetch(`${META_GRAPH_BASE}/${account.channel_id}/media`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      media_type: "REELS",
      video_url: signedVideoUrl,
      caption: options.caption.slice(0, 2200),
      access_token: accessToken,
    }),
  });

  const createJson = (await createRes.json()) as {
    id?: string;
    error?: { message?: string; code?: number };
  };

  if (!createRes.ok || !createJson.id) {
    const rawMsg = createJson.error?.message ?? "Failed to create Instagram Reels container.";
    throw new AppError(
      400,
      `Instagram Reels upload blocked: ${rawMsg} (Note: requires a Business/Creator account, public video URL, and Meta App Review for instagram_content_publish.)`,
      "INSTAGRAM_CONTAINER_ERROR",
    );
  }

  const containerId = createJson.id;

  // Step 2: Poll container status until FINISHED
  let finished = false;
  for (let attempt = 0; attempt < 24; attempt++) {
    await new Promise((r) => setTimeout(r, 2500));
    const statusRes = await fetch(
      `${META_GRAPH_BASE}/${containerId}?fields=status_code,status&access_token=${encodeURIComponent(accessToken)}`,
    );
    const statusJson = (await statusRes.json()) as {
      status_code?: string;
      status?: string;
    };

    if (statusJson.status_code === "FINISHED") {
      finished = true;
      break;
    }
    if (statusJson.status_code === "ERROR" || statusJson.status_code === "EXPIRED") {
      throw new AppError(
        400,
        `Instagram video processing failed (${statusJson.status_code}): ${statusJson.status ?? "ensure video is 9:16 H.264 MP4 under 90s."}`,
        "INSTAGRAM_PROCESSING_FAILED",
      );
    }
  }

  if (!finished) {
    throw new AppError(
      504,
      "Instagram took too long to process the Reel container. Check Instagram or try again.",
      "INSTAGRAM_PROCESSING_TIMEOUT",
    );
  }

  // Step 3: Publish the container
  const publishRes = await fetch(`${META_GRAPH_BASE}/${account.channel_id}/media_publish`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      creation_id: containerId,
      access_token: accessToken,
    }),
  });

  const publishJson = (await publishRes.json()) as {
    id?: string;
    error?: { message?: string };
  };

  if (!publishRes.ok || !publishJson.id) {
    throw new AppError(
      400,
      `Instagram publish failed: ${publishJson.error?.message ?? "unknown error"}`,
      "INSTAGRAM_PUBLISH_FAILED",
    );
  }

  let permalink: string | null = null;
  try {
    const mediaRes = await fetch(
      `${META_GRAPH_BASE}/${publishJson.id}?fields=permalink&access_token=${encodeURIComponent(accessToken)}`,
    );
    const mediaJson = (await mediaRes.json()) as { permalink?: string };
    permalink = mediaJson.permalink ?? null;
  } catch {
    permalink = null;
  }

  return { mediaId: publishJson.id, permalink };
}
