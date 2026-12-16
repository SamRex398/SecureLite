/**
 * Expiring, tamper-proof share links for reports: an HMAC-signed token that
 * names one scan and one format. Anyone holding the link can read that one
 * report until it expires, so links are short-lived and every use is audited.
 */
const crypto = require("crypto");
const { env } = require("../../config/env");
const { ServiceUnavailableError, NotFoundError } = require("../../utils/errors");

const FORMATS = new Set(["html", "pdf", "json"]);
const MAX_TTL_MINUTES = 7 * 24 * 60;

function secret() {
  if (!env.SHARE_LINK_SECRET) throw new ServiceUnavailableError("Share links are disabled: SHARE_LINK_SECRET is not configured");
  return env.SHARE_LINK_SECRET;
}

function sign(payload) {
  return crypto.createHmac("sha256", secret()).update(payload).digest("base64url");
}

function createShareToken({ scanId, format, ttlMinutes, now = Date.now() }) {
  const minutes = Math.min(Math.max(1, ttlMinutes), MAX_TTL_MINUTES);
  const payload = Buffer.from(
    JSON.stringify({ s: String(scanId), f: format, exp: now + minutes * 60_000, n: crypto.randomBytes(6).toString("hex") }),
  ).toString("base64url");
  return { token: `${payload}.${sign(payload)}`, expiresAt: new Date(now + minutes * 60_000) };
}

/** Returns {scanId, format} or throws NotFound (never reveals why a token was rejected). */
function verifyShareToken(token, now = Date.now()) {
  const [payload, signature] = String(token || "").split(".");
  if (!payload || !signature) throw new NotFoundError("Report");
  const expected = Buffer.from(sign(payload));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) throw new NotFoundError("Report");

  let data;
  try {
    data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  } catch {
    throw new NotFoundError("Report");
  }
  if (!FORMATS.has(data.f) || typeof data.exp !== "number" || data.exp < now) throw new NotFoundError("Report");
  return { scanId: data.s, format: data.f, expiresAt: new Date(data.exp) };
}

module.exports = { createShareToken, verifyShareToken, FORMATS, MAX_TTL_MINUTES };
