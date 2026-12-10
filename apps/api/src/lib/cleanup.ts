import { mkdtemp, readdir, rm, stat } from "fs/promises";
import { existsSync, mkdirSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { logger } from "./logger.js";
import { getFirestoreDb } from "./firebase.js";
import { isFirebaseConfigured } from "./env.js";
import { removeStorageFiles } from "../services/uploader.js";

const TEMP_ROOT = join(tmpdir(), "clipforge-jobs");
const ONE_DAY_MS = 24 * 60 * 60 * 1000;

export function ensureTempRoot(): string {
  if (!existsSync(TEMP_ROOT)) {
    mkdirSync(TEMP_ROOT, { recursive: true });
  }
  return TEMP_ROOT;
}

export async function createJobTempDir(jobId: string): Promise<string> {
  const root = ensureTempRoot();
  const safeId = jobId.replace(/[^a-zA-Z0-9_-]/g, "");
  return mkdtemp(join(root, `job-${safeId}-`));
}

export async function cleanupJobTempDir(dirPath: string | null | undefined): Promise<void> {
  if (!dirPath) return;
  try {
    await rm(dirPath, { recursive: true, force: true });
  } catch (err) {
    logger.warn({ err, dirPath }, "Failed to remove job temp directory");
  }
}

/**
 * Removes temp directories older than 24 hours and purges Storage artifacts
 * from failed jobs older than 24 hours.
 */
export async function runDailyCleanup(): Promise<void> {
  try {
    const root = ensureTempRoot();
    const entries = await readdir(root);
    const now = Date.now();

    for (const entry of entries) {
      const fullPath = join(root, entry);
      try {
        const info = await stat(fullPath);
        if (now - info.mtimeMs > ONE_DAY_MS) {
          await rm(fullPath, { recursive: true, force: true });
          logger.info({ fullPath }, "Daily cleanup removed stale temp folder");
        }
      } catch {
        // Ignore entries concurrently removed
      }
    }

    if (!isFirebaseConfigured()) return;

    const db = getFirestoreDb();
    const cutoffIso = new Date(now - ONE_DAY_MS).toISOString();

    const failedSnap = await db
      .collection("jobs")
      .where("status", "==", "failed")
      .where("updated_at", "<", cutoffIso)
      .limit(50)
      .get();

    if (failedSnap.empty) return;

    const pathsToDelete: string[] = [];
    for (const jobDoc of failedSnap.docs) {
      const clipsSnap = await db
        .collection("clips")
        .where("job_id", "==", jobDoc.id)
        .get();

      for (const clipDoc of clipsSnap.docs) {
        const data = clipDoc.data() as { storage_path?: string | null; thumbnail_path?: string | null };
        if (data.storage_path) pathsToDelete.push(data.storage_path);
        if (data.thumbnail_path) pathsToDelete.push(data.thumbnail_path);
      }
    }

    if (pathsToDelete.length > 0) {
      await removeStorageFiles(pathsToDelete);
      logger.info({ count: pathsToDelete.length }, "Daily cleanup purged failed job Storage files");
    }
  } catch (err) {
    logger.warn({ err }, "Daily cleanup encountered a non-fatal error");
  }
}

let cleanupTimer: NodeJS.Timeout | null = null;

export function startDailyCleanupScheduler(): void {
  void runDailyCleanup();
  if (!cleanupTimer) {
    cleanupTimer = setInterval(() => {
      void runDailyCleanup();
    }, ONE_DAY_MS);
    cleanupTimer.unref();
  }
}
