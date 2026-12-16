/**
 * Structured JSON logger. Log ids and outcomes, never personal data, tokens or
 * response bodies: fields named like secrets are redacted defensively.
 */
const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };
const REDACTED_KEYS = /pass(word)?|secret|token|api[-_]?key|authorization|cookie|email|phone/i;

function redact(value, depth = 0) {
  if (depth > 4 || value === null || typeof value !== "object") return value;
  if (value instanceof Error) {
    return { name: value.name, message: value.message, code: value.code };
  }
  if (Array.isArray(value)) return value.map((item) => redact(item, depth + 1));

  const output = {};
  for (const [key, inner] of Object.entries(value)) {
    output[key] = REDACTED_KEYS.test(key) ? "[redacted]" : redact(inner, depth + 1);
  }
  return output;
}

function createLogger(bindings = {}, minLevel = process.env.LOG_LEVEL || "info") {
  const threshold = LEVELS[minLevel] ?? LEVELS.info;

  function write(level, message, fields) {
    if (LEVELS[level] < threshold) return;
    const line = JSON.stringify({
      time: new Date().toISOString(),
      level,
      msg: message,
      ...redact(bindings),
      ...redact(fields || {}),
    });
    (level === "error" || level === "warn" ? process.stderr : process.stdout).write(`${line}\n`);
  }

  return {
    debug: (message, fields) => write("debug", message, fields),
    info: (message, fields) => write("info", message, fields),
    warn: (message, fields) => write("warn", message, fields),
    error: (message, fields) => write("error", message, fields),
    child: (extra) => createLogger({ ...bindings, ...extra }, minLevel),
  };
}

const logger = createLogger({ service: "securelite" });

module.exports = { logger, createLogger, redact };
