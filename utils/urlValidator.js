/**
 * Parses a scan target (URL, hostname, IPv4 or IPv6 address) into a canonical
 * form. Whether the target may be scanned is decided by the engagement scope,
 * not here: private ranges are legitimate for internal tests.
 */
const net = require("net");
const { ValidationError } = require("./errors");

const HOSTNAME_REGEX = /^(?=.{1,253}$)(?!-)([a-z0-9-]{1,63}\.)+[a-z][a-z0-9-]{0,62}$/i;

function scanModeFor(targetType) {
  if (targetType === "url") return "web";
  if (targetType === "ip") return "network";
  return "hybrid";
}

function parseTarget(input) {
  const raw = String(input || "").trim();
  if (!raw) throw new ValidationError("Target is required");
  if (raw.length > 2048) throw new ValidationError("Target is too long");

  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) {
    let url;
    try {
      url = new URL(raw);
    } catch {
      throw new ValidationError("Invalid URL");
    }
    if (!["http:", "https:"].includes(url.protocol)) throw new ValidationError("Only http and https URLs can be scanned");
    if (url.username || url.password) throw new ValidationError("URLs must not contain credentials");
    url.hash = "";
    const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
    return { targetType: "url", normalizedTarget: url.href, host, scanMode: "web" };
  }

  if (raw.includes("/") || /\s-\s|\d-\d/.test(raw)) {
    throw new ValidationError("CIDR and range targets are not supported yet; scan hosts individually");
  }

  const bare = raw.replace(/^\[|\]$/g, "").toLowerCase();
  if (net.isIP(bare)) {
    const hostForUrl = net.isIPv6(bare) ? `[${bare}]` : bare;
    return { targetType: "ip", normalizedTarget: `https://${hostForUrl}/`, host: bare, scanMode: scanModeFor("ip") };
  }
  if (HOSTNAME_REGEX.test(bare)) {
    return { targetType: "hostname", normalizedTarget: `https://${bare}/`, host: bare, scanMode: scanModeFor("hostname") };
  }
  throw new ValidationError("Target must be an http(s) URL, a hostname or an IP address");
}

module.exports = { parseTarget, scanModeFor };
