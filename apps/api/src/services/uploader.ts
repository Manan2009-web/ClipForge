import { copyFile, mkdir, readFile, rm } from "fs/promises";
import { existsSync } from "fs";
import { dirname, join, resolve } from "path";
import { env, isFirebaseConfigured } from "../lib/env.js";
import { getStorageBucket } from "../lib/firebase.js";
import { signMediaAccess } from "../lib/crypto.js";
import { logger } from "../lib/logger.js";

const LOCAL_PREFIX = "local:";
const LOCAL_STORAGE_ROOT = resolve(process.cwd(), "storage", "clips");

let cachedFirebaseBucketAvailable: boolean | null = null;

/**
 * Checks whether Firebase Storage bucket is enabled (Blaze plan) or if we should use local disk fallback.
 */
export async function isFirebaseStorageReady(): Promise<boolean> {
  if (env.STORAGE_MODE === "local") return false;
  if (!isFirebaseConfigured()) return false;
  if (cachedFirebaseBucketAvailable !== null) return cachedFirebaseBucketAvailable;

  try {
    const [exists] = await getStorageBucket().exists();
    cachedFirebaseBucketAvailable = Boolean(exists);
  } catch {
    cachedFirebaseBucketAvailable = false;
  }

  if (!cachedFirebaseBucketAvailable && env.STORAGE_MODE === "auto") {
    logger.info(
      { dir: LOCAL_STORAGE_ROOT },
      "Firebase Storage bucket unavailable (Spark plan) — using local disk storage for clips",
    );
  }

  return cachedFirebaseBucketAvailable;
}

export function resolveLocalClipAbsolutePath(storagePath: string): string | null {
  if (!storagePath.startsWith(LOCAL_PREFIX)) return null;
  const rel = storagePath.slice(LOCAL_PREFIX.length).replace(/\\/g, "/");
  if (rel.includes("..") || rel.startsWith("/")) return null;
  const abs = resolve(LOCAL_STORAGE_ROOT, rel);
  if (!abs.startsWith(LOCAL_STORAGE_ROOT)) return null;
  return abs;
}

export async function readClipBytes(storagePath: string): Promise<Buffer | null> {
  const localAbs = resolveLocalClipAbsolutePath(storagePath);
  if (localAbs) {
    if (!existsSync(localAbs)) return null;
    return readFile(localAbs);
  }

  const signedUrl = await getSignedClipUrl(storagePath, 600);
  if (!signedUrl) return null;
  const res = await fetch(signedUrl);
  if (!res.ok) return null;
  return Buffer.from(await res.arrayBuffer());
}

export async function uploadClipFiles(options: {
  userId: string;
  jobId: string;
  clipId: string;
  videoFilePath: string;
  thumbnailFilePath: string;
}): Promise<{ storagePath: string; thumbnailPath: string | null }> {
  const safeUserId = options.userId.replace(/[^a-zA-Z0-9_-]/g, "");
  const safeJobId = options.jobId.replace(/[^a-zA-Z0-9_-]/g, "");
  const safeClipId = options.clipId.replace(/[^a-zA-Z0-9_-]/g, "");

  const useFirebase = await isFirebaseStorageReady();

  if (useFirebase) {
    const bucket = getStorageBucket();
    const storagePath = `clips/${safeUserId}/${safeJobId}/${safeClipId}.mp4`;
    await bucket.upload(options.videoFilePath, {
      destination: storagePath,
      metadata: {
        contentType: "video/mp4",
        cacheControl: "private, max-age=3600",
      },
    });

    let thumbnailPath: string | null = null;
    if (existsSync(options.thumbnailFilePath)) {
      const thumbCandidate = `clips/${safeUserId}/${safeJobId}/${safeClipId}.jpg`;
      try {
        await bucket.upload(options.thumbnailFilePath, {
          destination: thumbCandidate,
          metadata: {
            contentType: "image/jpeg",
            cacheControl: "private, max-age=3600",
          },
        });
        thumbnailPath = thumbCandidate;
      } catch (err) {
        logger.warn({ err }, "Failed to upload clip thumbnail to Firebase Storage");
      }
    }

    return { storagePath, thumbnailPath };
  }

  // Local disk storage fallback (Firebase Spark free plan)
  const relVideo = `${safeUserId}/${safeJobId}/${safeClipId}.mp4`;
  const destVideo = join(LOCAL_STORAGE_ROOT, relVideo);
  await mkdir(dirname(destVideo), { recursive: true });
  await copyFile(options.videoFilePath, destVideo);

  let thumbnailPath: string | null = null;
  if (existsSync(options.thumbnailFilePath)) {
    const relThumb = `${safeUserId}/${safeJobId}/${safeClipId}.jpg`;
    const destThumb = join(LOCAL_STORAGE_ROOT, relThumb);
    await copyFile(options.thumbnailFilePath, destThumb);
    thumbnailPath = `${LOCAL_PREFIX}${relThumb}`;
  }

  return {
    storagePath: `${LOCAL_PREFIX}${relVideo}`,
    thumbnailPath,
  };
}

export async function getSignedClipUrl(
  storagePath: string | null,
  expiresInSeconds = 3600,
  downloadFilename?: string,
): Promise<string | null> {
  if (!storagePath) return null;

  if (storagePath.startsWith(LOCAL_PREFIX)) {
    const rel = storagePath.slice(LOCAL_PREFIX.length);
    const exp = Date.now() + expiresInSeconds * 1000;
    const sig = signMediaAccess(rel, exp, downloadFilename);
    const baseUrl = env.PUBLIC_API_URL ?? `http://localhost:${env.PORT}`;
    const qs = new URLSearchParams({
      path: rel,
      exp: String(exp),
      sig,
    });
    if (downloadFilename) {
      qs.set("download", downloadFilename);
    }
    return `${baseUrl}/api/media?${qs.toString()}`;
  }

  try {
    const bucket = getStorageBucket();
    const [url] = await bucket.file(storagePath).getSignedUrl({
      version: "v4",
      action: "read",
      expires: Date.now() + expiresInSeconds * 1000,
      ...(downloadFilename
        ? { responseDisposition: `attachment; filename="${downloadFilename}"` }
        : {}),
    });
    return url;
  } catch (err) {
    logger.warn({ err, storagePath }, "Failed to generate Firebase Storage signed URL");
    return null;
  }
}

export async function removeStorageFiles(paths: Array<string | null | undefined>): Promise<void> {
  const validPaths = paths.filter((p): p is string => typeof p === "string" && p.length > 0);
  if (validPaths.length === 0) return;

  await Promise.all(
    validPaths.map(async (p) => {
      const localAbs = resolveLocalClipAbsolutePath(p);
      if (localAbs) {
        await rm(localAbs, { force: true }).catch(() => undefined);
        return;
      }

      try {
        const bucket = getStorageBucket();
        await bucket.file(p).delete({ ignoreNotFound: true });
      } catch (err) {
        logger.warn({ err, path: p }, "Failed to delete Firebase Storage file");
      }
    }),
  );
}
