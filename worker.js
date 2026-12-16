/** Scan worker process entry point: `npm run start:worker`. */
const { env } = require("./config/env");
const { connectDatabase, disconnectDatabase } = require("./config/db");
const { hardBlocks, infraHostnamesFromEnv } = require("./services/scope/hardBlocks");
const { startWorker } = require("./jobs/scanWorker");
const { logger } = require("./utils/logger");

const INFRA_REFRESH_MS = 5 * 60 * 1000;

async function main() {
  await connectDatabase(env.mongoUrl);
  hardBlocks.addInfraCidrs(env.INFRA_BLOCKED_CIDRS);
  const infraHosts = infraHostnamesFromEnv(env);
  await hardBlocks.loadInfrastructure(infraHosts);
  // Re-resolve so a database failover or pod reschedule cannot leave the new address unblocked.
  const infraRefresh = setInterval(() => {
    hardBlocks.loadInfrastructure(infraHosts).catch((err) => logger.error("infrastructure block refresh failed", { err }));
  }, INFRA_REFRESH_MS);
  infraRefresh.unref();
  const worker = startWorker({ concurrency: env.WORKER_CONCURRENCY });
  logger.info("scan worker started", { concurrency: env.WORKER_CONCURRENCY });

  const shutdown = async (signal) => {
    logger.info("worker shutting down", { signal });
    // close() waits for active jobs; anything interrupted resumes from completedCheckIds on retry.
    await worker.close();
    await disconnectDatabase();
    process.exit(0);
  };
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}

main().catch((err) => {
  logger.error("worker failed to start", { err });
  process.exit(1);
});
