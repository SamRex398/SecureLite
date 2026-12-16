/**
 * Per-host politeness: a concurrency cap, a minimum spacing between requests,
 * exponential back-off on 429/502/503/504/timeouts, and a degradation trip
 * that stops the scan when the target looks like it is struggling.
 */
const { TargetDegradedError } = require("../../utils/errors");
const { sleep } = require("../../utils/timeout");

const THROTTLE_STATUSES = new Set([429, 503]);
const DEGRADED_STATUSES = new Set([502, 504]);

class HostThrottle {
  constructor({
    requestsPerSecond = 5,
    maxConcurrencyPerHost = 2,
    maxBackoffMs = 30_000,
    degradeAfterFailures = 8,
    now = Date.now,
    wait = sleep,
  } = {}) {
    this.intervalMs = Math.ceil(1000 / Math.max(1, requestsPerSecond));
    this.maxConcurrency = Math.max(1, maxConcurrencyPerHost);
    this.maxBackoffMs = maxBackoffMs;
    this.degradeAfter = degradeAfterFailures;
    this.now = now;
    this.wait = wait;
    this.hosts = new Map();
  }

  state(host) {
    let entry = this.hosts.get(host);
    if (!entry) {
      entry = { active: 0, waiters: [], nextAllowedAt: 0, backoffMs: 0, consecutiveFailures: 0, degraded: false };
      this.hosts.set(host, entry);
    }
    return entry;
  }

  async acquire(host) {
    const entry = this.state(host);
    if (entry.degraded) throw new TargetDegradedError(host, entry.consecutiveFailures);

    while (entry.active >= this.maxConcurrency) {
      await new Promise((resolve) => entry.waiters.push(resolve));
      if (entry.degraded) throw new TargetDegradedError(host, entry.consecutiveFailures);
    }
    entry.active += 1;

    const now = this.now();
    const startAt = Math.max(now, entry.nextAllowedAt);
    entry.nextAllowedAt = startAt + this.intervalMs + entry.backoffMs;
    if (startAt > now) await this.wait(startAt - now);
  }

  /**
   * @param {string} host
   * @param {{status?: number, error?: boolean, retryAfterMs?: number}} outcome
   */
  release(host, outcome = {}) {
    const entry = this.state(host);
    entry.active = Math.max(0, entry.active - 1);

    const struggling = outcome.error || THROTTLE_STATUSES.has(outcome.status) || DEGRADED_STATUSES.has(outcome.status);
    if (struggling) {
      entry.consecutiveFailures += 1;
      const doubled = entry.backoffMs ? entry.backoffMs * 2 : 1000;
      entry.backoffMs = Math.min(this.maxBackoffMs, Math.max(doubled, outcome.retryAfterMs || 0));
      if (entry.consecutiveFailures >= this.degradeAfter) entry.degraded = true;
    } else {
      entry.consecutiveFailures = 0;
      entry.backoffMs = entry.backoffMs < 200 ? 0 : Math.floor(entry.backoffMs / 2);
    }

    const next = entry.waiters.shift();
    if (next) next();
  }

  isDegraded(host) {
    return this.state(host).degraded;
  }
}

function parseRetryAfter(value, now = Date.now()) {
  if (!value) return 0;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const date = Date.parse(value);
  return Number.isNaN(date) ? 0 : Math.max(0, date - now);
}

module.exports = { HostThrottle, parseRetryAfter };
