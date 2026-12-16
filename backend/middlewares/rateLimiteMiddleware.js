/**
 * Fixed-window, per-client rate limiter for the SecureLite API itself.
 * In-memory is acceptable while there is a single API instance; move the
 * counters to Redis before running more than one.
 */
function rateLimit({ windowMs = 60_000, max = 300, keyPrefix = "global" } = {}) {
  const hits = new Map();

  const sweeper = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of hits) {
      if (entry.resetAt <= now) hits.delete(key);
    }
  }, windowMs);
  sweeper.unref();

  return (req, res, next) => {
    const now = Date.now();
    const key = `${keyPrefix}:${req.auth?.keyId || req.ip}`;
    let entry = hits.get(key);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + windowMs };
      hits.set(key, entry);
    }
    entry.count += 1;

    res.setHeader("RateLimit-Limit", String(max));
    res.setHeader("RateLimit-Remaining", String(Math.max(0, max - entry.count)));

    if (entry.count > max) {
      res.setHeader("Retry-After", String(Math.ceil((entry.resetAt - now) / 1000)));
      return res.status(429).json({ success: false, code: "rate_limited", message: "Too many requests" });
    }
    return next();
  };
}

module.exports = { rateLimit };
