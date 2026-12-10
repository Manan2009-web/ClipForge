import "dotenv/config";
import { logger } from "./lib/logger.js";
import { startWorkers, stopWorkers } from "./jobs/workerRunner.js";

async function main(): Promise<void> {
  logger.info("ClipForge standalone Firebase worker starting...");
  const ok = await startWorkers();
  if (!ok) {
    logger.error("Worker could not connect to Firebase. Check service account credentials.");
    process.exit(1);
  }
}

void main();

for (const sig of ["SIGTERM", "SIGINT"] as const) {
  process.on(sig, () => {
    logger.info({ sig }, "Worker shutting down gracefully...");
    stopWorkers();
    process.exit(0);
  });
}
