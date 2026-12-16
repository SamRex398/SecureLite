/**
 * Output encoding and secret redaction. Everything a target returns is
 * attacker-controlled, so reports encode it and evidence masks secrets in it.
 */
const HTML_ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;", "`": "&#96;" };

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"'`]/g, (char) => HTML_ESCAPES[char]);
}

const SECRET_PATTERNS = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,
  /\bgh[pousr]_[A-Za-z0-9]{30,}\b/g,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/g,
  /\bsk_(live|test)_[A-Za-z0-9]{16,}\b/g,
];

// key=value / "key": "value" pairs whose key names a secret.
const SECRET_ASSIGNMENT =
  /((?:pass(?:word)?|passwd|secret|token|api[_-]?key|access[_-]?key|private[_-]?key|client[_-]?secret|auth)[\w-]*["']?\s*[:=]\s*["']?)([^\s"'&,;}<]{4,})/gi;

function maskToken(token) {
  const text = String(token);
  return text.length <= 8 ? "****" : `${text.slice(0, 4)}****`;
}

function maskSecrets(value) {
  let text = String(value ?? "");
  for (const pattern of SECRET_PATTERNS) {
    text = text.replace(pattern, (match) => maskToken(match));
  }
  return text.replace(SECRET_ASSIGNMENT, (_, prefix, secret) => `${prefix}${maskToken(secret)}`);
}

const SENSITIVE_HEADERS = new Set([
  "authorization",
  "proxy-authorization",
  "cookie",
  "set-cookie",
  "x-api-key",
  "x-auth-token",
]);

function maskHeaders(headers = {}) {
  const output = {};
  for (const [name, value] of Object.entries(headers)) {
    const lower = name.toLowerCase();
    if (SENSITIVE_HEADERS.has(lower)) {
      const values = Array.isArray(value) ? value : [value];
      output[lower] = values.map((item) => {
        const text = String(item);
        const eq = text.indexOf("=");
        // Keep cookie names (useful evidence) but mask their values.
        return eq > 0 && lower.includes("cookie") ? `${text.slice(0, eq)}=****` : maskToken(text);
      });
    } else {
      output[lower] = value;
    }
  }
  return output;
}

function truncate(value, max = 2000) {
  const text = String(value ?? "");
  return text.length > max ? `${text.slice(0, max)}…[truncated ${text.length - max} chars]` : text;
}

/** CSV/XLSX formula-injection guard for exported cells. */
function escapeCsvCell(value) {
  const text = String(value ?? "");
  const guarded = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[",\n\r]/.test(guarded) ? `"${guarded.replace(/"/g, '""')}"` : guarded;
}

module.exports = { escapeHtml, maskSecrets, maskHeaders, maskToken, truncate, escapeCsvCell };
