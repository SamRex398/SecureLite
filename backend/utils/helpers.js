const crypto = require("crypto");

function sha256(value) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function randomToken(bytes = 8) {
  return crypto.randomBytes(bytes).toString("hex");
}

/** Constant-time string comparison that does not leak length via early exit. */
function safeEqual(left, right) {
  const a = crypto.createHash("sha256").update(String(left)).digest();
  const b = crypto.createHash("sha256").update(String(right)).digest();
  return crypto.timingSafeEqual(a, b);
}

module.exports = { sha256, randomToken, safeEqual };
