import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from "crypto";
import { env } from "./env.js";
import { AppError } from "../middleware/error.js";

function getEncryptionKeyBytes(): Buffer {
  const raw = env.TOKEN_ENCRYPTION_KEY?.trim();
  if (!raw) {
    throw new AppError(
      400,
      "TOKEN_ENCRYPTION_KEY is missing in apps/api/.env. Generate 64 hex chars before connecting OAuth accounts.",
      "ENCRYPTION_KEY_MISSING",
    );
  }
  if (/^[0-9a-fA-F]{64}$/.test(raw)) {
    return Buffer.from(raw, "hex");
  }
  const b64 = Buffer.from(raw, "base64");
  if (b64.length === 32) {
    return b64;
  }
  throw new AppError(
    500,
    "TOKEN_ENCRYPTION_KEY must be 64 hex characters (32 bytes).",
    "ENCRYPTION_KEY_INVALID",
  );
}

export interface EncryptedTokenBundle {
  encryptedAccessToken: string;
  encryptedRefreshToken: string | null;
  ivHex: string;
  tagHex: string;
}

/**
 * Encrypts access + optional refresh token together using AES-256-GCM.
 */
export function encryptTokenPair(
  accessToken: string,
  refreshToken?: string | null,
): EncryptedTokenBundle {
  const key = getEncryptionKeyBytes();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);

  const payload = JSON.stringify({
    access: accessToken,
    refresh: refreshToken ?? null,
  });

  const encrypted = Buffer.concat([cipher.update(payload, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();

  return {
    encryptedAccessToken: encrypted.toString("hex"),
    encryptedRefreshToken: refreshToken ? "bundled" : null,
    ivHex: iv.toString("hex"),
    tagHex: tag.toString("hex"),
  };
}

export function decryptTokenPair(bundle: {
  encrypted_access_token: string;
  token_iv: string;
  token_tag: string;
}): { accessToken: string; refreshToken: string | null } {
  const key = getEncryptionKeyBytes();
  const iv = Buffer.from(bundle.token_iv, "hex");
  const tag = Buffer.from(bundle.token_tag, "hex");
  const ciphertext = Buffer.from(bundle.encrypted_access_token, "hex");

  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);

  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
  const parsed = JSON.parse(decrypted) as { access: string; refresh: string | null };
  return {
    accessToken: parsed.access,
    refreshToken: parsed.refresh,
  };
}

function getStateSecret(): string {
  return (
    env.TOKEN_ENCRYPTION_KEY?.trim() ||
    env.FIREBASE_PRIVATE_KEY?.trim() ||
    env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim() ||
    "clipforge-dev-state-secret"
  );
}

export function signOAuthState(payload: { userId: string; provider: "youtube" | "instagram" }): string {
  const body = Buffer.from(
    JSON.stringify({
      ...payload,
      exp: Date.now() + 10 * 60 * 1000,
      nonce: randomBytes(8).toString("hex"),
    }),
  ).toString("base64url");

  const sig = createHmac("sha256", getStateSecret()).update(body).digest("base64url");
  return `${body}.${sig}`;
}

export function verifyOAuthState(
  state: string,
  expectedProvider: "youtube" | "instagram",
): { userId: string } {
  const [body, sig] = state.split(".");
  if (!body || !sig) {
    throw new AppError(400, "Invalid OAuth state parameter.", "INVALID_OAUTH_STATE");
  }

  const expectedSig = createHmac("sha256", getStateSecret()).update(body).digest("base64url");
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !timingSafeEqual(sigBuf, expBuf)) {
    throw new AppError(400, "OAuth state signature verification failed.", "INVALID_OAUTH_STATE");
  }

  const decoded = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as {
    userId: string;
    provider: string;
    exp: number;
  };

  if (decoded.provider !== expectedProvider || Date.now() > decoded.exp) {
    throw new AppError(400, "OAuth login session expired. Please try connecting again.", "OAUTH_EXPIRED");
  }

  return { userId: decoded.userId };
}

export function signMediaAccess(relPath: string, expMs: number, downloadName?: string): string {
  const payload = `${relPath}|${expMs}|${downloadName ?? ""}`;
  return createHmac("sha256", getStateSecret()).update(payload).digest("base64url");
}

export function verifyMediaAccess(
  relPath: string,
  expMs: number,
  sig: string,
  downloadName?: string,
): boolean {
  if (!Number.isFinite(expMs) || Date.now() > expMs) return false;
  const expected = signMediaAccess(relPath, expMs, downloadName);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
