/**
 * Producer side of the scan queue (used by the API). The job id is the scan
 * id, so a scan can never be queued twice, and the offline queue is disabled
 * so the API fails fast with 503 when Redis is down instead of hanging.
 */
const { Queue } = require("bullmq");
const { redisConnection } = require("../config/redis");
const { ServiceUnavailableError } = require("../utils/errors");
const { withTimeout } = require("../utils/timeout");

const ENQUEUE_TIMEOUT_MS = 5000;

const QUEUE_NAME = "scanQueue";
let queue = null;

function getQueue() {
  if (!queue) {
    queue = new Queue(QUEUE_NAME, {
      connection: { ...redisConnection, enableOfflineQueue: false, maxRetriesPerRequest: 1 },
    });
    // Connection errors surface on add(); this listener only prevents an unhandled 'error' event.
    queue.on("error", () => {});
  }
  return queue;
}

async function addScanJob({ scanId, priority = 5 }) {
  try {
    // BullMQ waits for a connection before adding; bound it so a Redis outage becomes a 503.
    return await withTimeout(getQueue().add(
      "scan-job",
      { scanId },
      {
        jobId: scanId,
        priority,
        attempts: 3,
        backoff: { type: "exponential", delay: 5000 },
        removeOnComplete: 500,
        removeOnFail: 1000,
      },
    ), ENQUEUE_TIMEOUT_MS, "enqueue scan");
  } catch (error) {
    throw new ServiceUnavailableError(`Scan queue unavailable: ${error.message}`);
  }
}

async function closeQueue() {
  if (queue) await queue.close();
  queue = null;
}

module.exports = { QUEUE_NAME, addScanJob, closeQueue, getQueue };
