/**
 * Consumer side of the scan queue. Runs in its own process (worker.js) so
 * scanners scale independently of the API and a scan cannot stall API requests.
 */
const { Worker, UnrecoverableError } = require("bullmq");
const { redisConnection } = require("../config/redis");
const { QUEUE_NAME } = require("./scanQueue");
const Scan = require("../models/Scan");
const { executeScan, TerminalScanError } = require("../services/scanExecutor");
const { recordAudit } = require("../services/audit/auditLog");
const { logger } = require("../utils/logger");

async function processJob(job) {
  const { scanId } = job.data;
  const isFinalAttempt = job.attemptsMade + 1 >= (job.opts.attempts || 1);
  try {
    return await executeScan(scanId, {
      isFinalAttempt,
      onProgress: (progress) => job.updateProgress(progress),
    });
  } catch (error) {
    if (error instanceof TerminalScanError) {
      const scan = await Scan.findByIdAndUpdate(scanId, {
        $set: { status: error.status, "report.errorMessage": error.message, "report.completedAt": new Date() },
      });
      if (scan) {
        await recordAudit({ actor: "worker", action: "scan.failed", engagementId: scan.engagementId, scanId: scan._id, details: { reason: error.message } });
      }
      throw new UnrecoverableError(error.message);
    }
    throw error;
  }
}

function startWorker({ concurrency }) {
  const worker = new Worker(QUEUE_NAME, processJob, {
    connection: { ...redisConnection, maxRetriesPerRequest: null },
    concurrency,
    // A crashed worker's job is picked up again after this lock expires (resumable via completedCheckIds).
    lockDuration: 60_000,
  });
  worker.on("completed", (job, result) => logger.info("scan job finished", { jobId: job.id, status: result?.status }));
  worker.on("failed", (job, err) => logger.warn("scan job failed", { jobId: job?.id, attempts: job?.attemptsMade, err }));
  worker.on("error", (err) => logger.error("worker error", { err }));
  return worker;
}

module.exports = { startWorker, processJob };
