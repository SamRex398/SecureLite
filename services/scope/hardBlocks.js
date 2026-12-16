/**
 * Destinations the scanner must never reach, whatever an engagement says:
 * cloud metadata services, loopback, link-local, and SecureLite's own
 * infrastructure (database, queue, API). Internal private ranges are NOT here:
 * internal pentests legitimately need them and they are allowed per engagement.
 */
const dns = require("dns").promises;
const net = require("net");
const { parseCidr, buildBlockList, blockListHas, normalizeIp, embeddedIpv4, ipFamily } = require("./ipUtils");

const ALWAYS_BLOCKED_CIDRS = [
  "0.0.0.0/8", // "this network"; 0.0.0.0 reaches loopback on many stacks
  "127.0.0.0/8", // loopback
  "169.254.0.0/16", // link-local, includes 169.254.169.254 metadata (AWS, Azure, GCP, OCI)
  "100.100.100.200/32", // Alibaba Cloud metadata
  "168.63.129.16/32", // Azure WireServer
  "224.0.0.0/4", // multicast
  "255.255.255.255/32",
  "::/128",
  "::1/128",
  "fe80::/10", // IPv6 link-local
  "fd00:ec2::254/128", // AWS IMDS over IPv6
  "ff00::/8", // IPv6 multicast
].map(parseCidr);

const ALWAYS_BLOCKED_HOSTNAMES = new Set([
  "localhost",
  "metadata",
  "metadata.google.internal",
  "metadata.goog",
  "instance-data",
  "instance-data.ec2.internal",
]);

function hostnameFromUrl(value) {
  try {
    return new URL(value).hostname;
  } catch {
    return null;
  }
}

/** Hostnames SecureLite itself depends on, read from its own configuration. */
function infraHostnamesFromEnv(env) {
  const hosts = new Set();
  if (env.mongoUrl) {
    // mongodb:// URLs may list several comma-separated hosts.
    const match = env.mongoUrl.match(/^mongodb(\+srv)?:\/\/(?:[^@/]*@)?([^/?]+)/i);
    if (match) {
      for (const hostPort of match[2].split(",")) {
        hosts.add(hostPort.replace(/:\d+$/, "").replace(/^\[|\]$/g, "").toLowerCase());
      }
      if (match[1]) hosts.add(`_mongodb._tcp.${match[2].toLowerCase()}`);
    }
  }
  if (env.REDIS_HOST) hosts.add(env.REDIS_HOST.toLowerCase());
  for (const entry of env.INFRA_BLOCKED_HOSTS || []) {
    hosts.add((hostnameFromUrl(entry) || entry).toLowerCase());
  }
  return [...hosts];
}

class HardBlockList {
  /** @param {{blockedCidrs?: object[]}} [options] tests may pass a reduced list to reach local lab servers */
  constructor({ blockedCidrs = ALWAYS_BLOCKED_CIDRS } = {}) {
    this.cidrList = buildBlockList(blockedCidrs);
    // A BlockList compares parsed addresses, so alternative spellings cannot slip past it.
    this.infraList = new net.BlockList();
    this.infraHostnames = new Set();
  }

  /** Blocks the scanner's own networks (VPC, Docker bridge) given as CIDRs. */
  addInfraCidrs(cidrs) {
    for (const raw of cidrs) {
      const cidr = parseCidr(raw);
      if (!cidr) throw new Error(`INFRA_BLOCKED_CIDRS entry is not a valid CIDR: ${raw}`);
      this.infraList.addSubnet(cidr.address, cidr.prefix, cidr.family);
    }
  }

  /**
   * Resolves SecureLite's own hosts so a target resolving to them is refused. Addresses
   * accumulate across calls, so a periodic reload after a failover only ever widens the block.
   */
  async loadInfrastructure(hostnames, resolver = dns) {
    for (const entry of hostnames) {
      if (entry.startsWith("_mongodb._tcp.")) {
        const records = await resolver.resolveSrv(entry).catch(() => []);
        for (const record of records) {
          await this.addInfraHost(record.name, resolver);
        }
        continue;
      }
      await this.addInfraHost(entry, resolver);
    }
  }

  async addInfraHost(hostname, resolver = dns) {
    const normalized = normalizeIp(hostname);
    if (ipFamily(normalized)) {
      this.addInfraAddress(normalized);
      return;
    }
    this.infraHostnames.add(hostname.toLowerCase().replace(/\.$/, ""));
    const addresses = await resolver.lookup(hostname, { all: true }).catch(() => []);
    for (const { address } of addresses) this.addInfraAddress(normalizeIp(address));
  }

  addInfraAddress(address) {
    this.infraList.addAddress(address, ipFamily(address));
  }

  /** Returns a reason string when the hostname is blocked, otherwise null. */
  hostnameBlockReason(hostname) {
    const host = String(hostname || "").toLowerCase().replace(/\.$/, "");
    if (ALWAYS_BLOCKED_HOSTNAMES.has(host) || host.endsWith(".localhost")) {
      return `hostname ${host} is permanently blocked`;
    }
    if (this.infraHostnames.has(host)) return `hostname ${host} is SecureLite infrastructure`;
    return null;
  }

  /** Returns a reason string when the address is blocked, otherwise null. */
  addressBlockReason(ip) {
    const address = normalizeIp(ip);
    if (!ipFamily(address)) return `invalid address ${ip}`;
    const embedded = embeddedIpv4(address);
    for (const candidate of embedded ? [address, embedded] : [address]) {
      if (blockListHas(this.cidrList, candidate)) {
        return `address ${address} is in a permanently blocked range (loopback, link-local, metadata or multicast)`;
      }
      if (blockListHas(this.infraList, candidate)) return `address ${address} belongs to SecureLite infrastructure`;
    }
    return null;
  }
}

const hardBlocks = new HardBlockList();

module.exports = { HardBlockList, hardBlocks, infraHostnamesFromEnv, ALWAYS_BLOCKED_CIDRS };
