/**
 * The single gate every outbound connection passes through. It decides, per
 * URL and per resolved address, whether the engagement authorises the target,
 * and returns one pinned address so DNS cannot change between check and connect.
 */
const dns = require("dns").promises;
const { ScopeViolationError, ScanAbortedError } = require("../../utils/errors");
const { normalizeIp, embeddedIpv4, ipFamily, parseCidr, buildBlockList, blockListHas } = require("./ipUtils");
const { ScopeMatcher } = require("./scopeEntries");
const { hardBlocks: defaultHardBlocks } = require("./hardBlocks");

const ALLOWED_PROTOCOLS = new Set(["http:", "https:"]);

/**
 * Private and special-use ranges. A host that is in scope only by name may not resolve
 * into these unless a CIDR include covers the address: whoever controls the target's DNS
 * (or a dangling in-scope subdomain) could otherwise aim the scanner at our own network.
 */
const NAME_ONLY_FORBIDDEN = buildBlockList(
  [
    "10.0.0.0/8",
    "172.16.0.0/12",
    "192.168.0.0/16",
    "100.64.0.0/10", // carrier-grade NAT
    "192.0.0.0/24", // IETF protocol assignments
    "198.18.0.0/15", // benchmarking
    "fc00::/7", // IPv6 unique local
    "fec0::/10", // deprecated IPv6 site-local, still routed internally by some networks
  ].map(parseCidr),
);

function isPrivateAddress(address) {
  const embedded = embeddedIpv4(address);
  return blockListHas(NAME_ONLY_FORBIDDEN, address) || Boolean(embedded && blockListHas(NAME_ONLY_FORBIDDEN, embedded));
}

async function systemResolve(hostname) {
  return dns.lookup(hostname, { all: true, verbatim: true });
}

class ScopeGuard {
  /**
   * @param {object} options
   * @param {{include: object[], exclude: object[]}} options.scope parsed engagement scope
   * @param {{start?: Date, end?: Date}} [options.testingWindow]
   * @param {import('./hardBlocks').HardBlockList} [options.hardBlocks]
   * @param {(host: string) => Promise<{address: string, family: number}[]>} [options.resolve]
   * @param {() => number} [options.now]
   */
  constructor({ scope, testingWindow = {}, hardBlocks = defaultHardBlocks, resolve = systemResolve, now = Date.now }) {
    this.matcher = new ScopeMatcher(scope);
    this.testingWindow = testingWindow;
    this.hardBlocks = hardBlocks;
    this.resolve = resolve;
    this.now = now;
  }

  assertWithinWindow() {
    const now = this.now();
    const { start, end } = this.testingWindow;
    if (start && now < new Date(start).getTime()) throw new ScanAbortedError("testing window has not opened yet");
    if (end && now > new Date(end).getTime()) throw new ScanAbortedError("testing window has closed");
  }

  /** Checks protocol, hard-blocked names and the engagement's name-level rules. */
  checkUrl(rawUrl) {
    let url;
    try {
      url = rawUrl instanceof URL ? rawUrl : new URL(rawUrl);
    } catch {
      throw new ScopeViolationError(`Invalid URL: ${rawUrl}`);
    }
    if (!ALLOWED_PROTOCOLS.has(url.protocol)) {
      throw new ScopeViolationError(`Protocol ${url.protocol} is not allowed`);
    }
    if (url.username || url.password) {
      throw new ScopeViolationError("URLs with embedded credentials are not allowed");
    }
    return this.checkHost(url.hostname, url);
  }

  /** Name-level decision for a bare host (network checks) or a URL's host. */
  checkHost(rawHost, url = null) {
    const host = normalizeIp(rawHost);
    const isIpLiteral = Boolean(ipFamily(host));

    if (!isIpLiteral) {
      const reason = this.hardBlocks.hostnameBlockReason(host);
      if (reason) throw new ScopeViolationError(`Blocked target: ${reason}`);
    }

    const decision = url ? this.matcher.matchUrl(url) : this.matcher.matchUrl(new URL(`http://${isIpLiteral && host.includes(":") ? `[${host}]` : host}/`));
    if (decision === "excluded") {
      throw new ScopeViolationError(`${url ? url.href : host} is explicitly out of scope`);
    }
    // An IP literal needs no DNS, so its address rules can be decided here too.
    if (isIpLiteral) {
      const reason = this.hardBlocks.addressBlockReason(host);
      if (reason) throw new ScopeViolationError(`Blocked target: ${reason}`);
      if (this.matcher.addressExcluded(host)) throw new ScopeViolationError(`${host} is explicitly out of scope`);
      if (decision !== "included" && !this.matcher.addressIncluded(host)) {
        throw new ScopeViolationError(`${host} is not in the engagement scope`);
      }
    }
    return { url, host, isIpLiteral, matchedByName: decision === "included" };
  }

  /**
   * Resolves the host once, validates every address, and returns the address
   * to connect to. Any hard-blocked address in the answer refuses the whole
   * name: a record set mixing public and metadata addresses is a rebinding attempt.
   */
  async pinHost(rawHost, url = null) {
    this.assertWithinWindow();
    const { host, isIpLiteral, matchedByName } = this.checkHost(rawHost, url);

    const answers = isIpLiteral
      ? [{ address: host, family: host.includes(":") ? 6 : 4 }]
      : await this.resolve(host).catch((err) => {
          throw new ScopeViolationError(`DNS resolution failed for ${host}: ${err.code || err.message}`);
        });
    if (!answers.length) throw new ScopeViolationError(`No addresses found for ${host}`);

    for (const answer of answers) {
      const reason = this.hardBlocks.addressBlockReason(answer.address);
      if (reason) throw new ScopeViolationError(`Blocked target ${host}: ${reason}`);
    }

    const allowed = answers
      .map((answer) => ({ address: normalizeIp(answer.address), family: answer.family }))
      .filter(({ address }) => !this.matcher.addressExcluded(address))
      .filter(({ address }) => this.matcher.addressIncluded(address) || (matchedByName && !isPrivateAddress(address)));

    if (!allowed.length) {
      throw new ScopeViolationError(`${host} is not in the engagement scope`, {
        host,
        resolved: answers.map((answer) => answer.address),
      });
    }

    // Prefer IPv4 when both exist; it is what most targets serve consistently.
    const pinned = allowed.find((entry) => entry.family === 4) || allowed[0];
    return { host, address: pinned.address, family: pinned.family, allAddresses: allowed.map((entry) => entry.address) };
  }

  /** Convenience for URL-based callers. */
  async pinUrl(rawUrl) {
    const { url } = this.checkUrl(rawUrl);
    const pinned = await this.pinHost(url.hostname, url);
    return { url, ...pinned };
  }
}

module.exports = { ScopeGuard };
