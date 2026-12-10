import { logger } from "../lib/logger.js";
import { startDailyCleanupScheduler } from "../lib/cleanup.js";
import {
  startFirestoreQueueWorker,
  stopFirestoreQueueWorker,
} from "../lib/jobQueue.js";
import { processClipJob } from "./pipeline.js";
import { pollChannelAutomations } from "../services/automations.js";
import { processDueScheduledPublishes } from "../services/publishing.js";

/**
 * Starts the Firestore-backed job queue worker, periodic schedulers,
 * and the 24-hour temp/failed-job cleanup scheduler.
 */
export async function startWorkers(): Promise<boolean> {
  startDailyCleanupScheduler();

  try {
    return await startFirestoreQueueWorker({
      processJob: processClipJob,
      pollChannels: pollChannelAutomations,
      publishScheduled: processDueScheduledPublishes,
    });
  } catch (err) {
    logger.warn({ err }, "Worker queue could not start cleanly.");
    return false;
  }
}

export function stopWorkers(): void {
  stopFirestoreQueueWorker();
}
