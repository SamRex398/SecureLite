/**
 * Parses the human-entered scope lines of an engagement ("*.client.com",
 * "https://app.client.com/api/", "10.20.0.0/16") into typed entries, and
 * matches URLs and addresses against them.
 */
const { parseCidr, buildBlockList, blockListHas, normalizeIp, embeddedIpv4, ipFamily } = require("./ipUtils");

const HOSTNAME_REGEX = /^(?=.{1,253}$)(?!-)([a-z0-9-]{1,63}\.)*[a-z0-9-]{1,63}$/;

function parseScopeEntry(raw) {
  const value = String(raw || "").trim();
  if (!value) return { error: "empty scope entry" };

  if (/^https?:\/\//i.test(value)) {
    let url;
    try {
      url = new URL(value);
    } catch {
      return { error: `invalid URL prefix: ${value}` };
    }
    const path = canonicalPath(url.pathname || "/");
    if (path === null) return { error: `URL prefix has an undecodable path: ${value}` };
    const origin = canonicalOrigin(url);
    return { kind: "url_prefix", value: `${origin}${path}`, origin, path, raw: value };
  }

  const cidr = parseCidr(value);
  if (cidr) return { kind: "cidr", value: `${cidr.address}/${cidr.prefix}`, ...cidr, raw: value };

  const lower = value.toLowerCase().replace(/\.$/, "");
  if (lower.startsWith("*.")) {
    const domain = lower.slice(2);
    if (!HOSTNAME_REGEX.test(domain) || !domain.includes(".")) return { error: `invalid wildcard domain: ${value}` };
    return { kind: "domain", value: domain, includeSubdomains: true, raw: value };
  }
  if (HOSTNAME_REGEX.test(lower)) {
    return { kind: "domain", value: lower, includeSubdomains: false, raw: value };
  }
  return { error: `unrecognised scope entry: ${value}` };
}

function parseScopeEntries(lines) {
  const entries = [];
  const errors = [];
  for (const line of lines || []) {
    const parsed = parseScopeEntry(line);
    if (parsed.error) errors.push(parsed.error);
    else entries.push(parsed);
  }
  return { entries, errors };
}

/** Origin with the DNS root dot removed: "app.client.com." is the same host as "app.client.com". */
function canonicalOrigin(url) {
  const host = url.hostname.replace(/\.$/, "");
  return `${url.protocol}//${host}${url.port ? `:${url.port}` : ""}`;
}

/**
 * The path a typical server would route to: percent-escapes decoded (encoded slashes and
 * backslashes become separators), repeated slashes collapsed, dot segments resolved.
 * Decodes until stable, so a server that decodes twice ("%2561dmin") cannot reach an
 * excluded path. Returns null when the path cannot be decoded, so callers can fail closed.
 */
const MAX_DECODE_ROUNDS = 4;

function canonicalPath(rawPath) {
  let decoded = rawPath;
  for (let round = 0; round < MAX_DECODE_ROUNDS; round += 1) {
    let next = decoded.replace(/%2f|%5c/gi, "/");
    try {
      next = decodeURIComponent(next);
    } catch {
      return null;
    }
    if (next === decoded) break;
    decoded = next;
  }
  const segments = [];
  for (const rawSegment of decoded.replace(/\\/g, "/").split("/")) {
    // Servlet containers ignore ";params" in a segment: "/admin;x/" and "/admin..;/" route like "/admin/" and "/admin/../".
    // IIS/Windows also drop trailing dots and spaces, so "admin.." is "admin" there.
    const withoutParams = rawSegment.split(";")[0];
    const segment = /^\.+$/.test(withoutParams) ? withoutParams : withoutParams.replace(/[. ]+$/, "");
    if (segment === "" || segment === ".") continue;
    if (segment === "..") segments.pop();
    else segments.push(segment);
  }
  const trailing = decoded.endsWith("/") && segments.length ? "/" : "";
  return `/${segments.join("/")}${trailing}`;
}

function domainMatches(entry, host) {
  if (host === entry.value) return true;
  return entry.includeSubdomains && host.endsWith(`.${entry.value}`);
}

/**
 * Compares on path segment boundaries ("/app/" must not match "/application").
 * Exclusions compare case-insensitively, because many servers route paths that way,
 * and an undecodable path counts as excluded: when in doubt, stay out.
 */
function urlPrefixMatches(entry, url, { forExclusion }) {
  if (canonicalOrigin(url) !== entry.origin) return false;
  const canonical = canonicalPath(url.pathname);
  if (canonical === null) return forExclusion;
  const fold = (value) => (forExclusion ? value.toLowerCase() : value);
  const entryPath = fold(entry.path);
  const prefix = entryPath.endsWith("/") ? entryPath : `${entryPath}/`;
  const path = fold(canonical.endsWith("/") ? canonical : `${canonical}/`);
  return path.startsWith(prefix) || fold(canonical) === entryPath;
}

/** Compiled include/exclude matcher for one engagement. */
class ScopeMatcher {
  constructor({ include = [], exclude = [] }) {
    this.include = include;
    this.exclude = exclude;
    this.includeCidrs = buildBlockList(include.filter((entry) => entry.kind === "cidr"));
    this.excludeCidrs = buildBlockList(exclude.filter((entry) => entry.kind === "cidr"));
  }

  /** Name-level decision for a URL: "excluded", "included" or "unmatched" (an IP rule may still apply). */
  matchUrl(url) {
    const host = normalizeIp(url.hostname).replace(/\.$/, "");
    const isIp = Boolean(ipFamily(host));

    for (const entry of this.exclude) {
      if (entry.kind === "domain" && !isIp && domainMatches(entry, host)) return "excluded";
      if (entry.kind === "url_prefix" && urlPrefixMatches(entry, url, { forExclusion: true })) return "excluded";
      if (entry.kind === "cidr" && isIp && this.addressExcluded(host)) return "excluded";
    }
    for (const entry of this.include) {
      if (entry.kind === "domain" && !isIp && domainMatches(entry, host)) return "included";
      if (entry.kind === "url_prefix" && urlPrefixMatches(entry, url, { forExclusion: false })) return "included";
    }
    return "unmatched";
  }

  addressIncluded(ip) {
    return blockListHas(this.includeCidrs, ip);
  }

  /** Also checks the IPv4 host behind a NAT64/6to4 address, so translation cannot reach an excluded host. */
  addressExcluded(ip) {
    const embedded = embeddedIpv4(ip);
    return blockListHas(this.excludeCidrs, ip) || Boolean(embedded && blockListHas(this.excludeCidrs, embedded));
  }
}

module.exports = { parseScopeEntry, parseScopeEntries, ScopeMatcher };
