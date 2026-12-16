const net = require("net");

/**
 * Returns the one canonical spelling of an address so string comparisons cannot be
 * bypassed by alternative forms ("fd12:0::5", "0:0:0:0:0:ffff:a00:5"). IPv6 goes through
 * the WHATWG URL serializer (RFC 5952 compression), then IPv4-mapped addresses are
 * unwrapped because connecting to them reaches the IPv4 host. Non-addresses come back
 * lowercased and otherwise untouched.
 */
function normalizeIp(input) {
  let ip = String(input || "").trim().toLowerCase();
  if (ip.startsWith("[") && ip.endsWith("]")) ip = ip.slice(1, -1);
  const zone = ip.indexOf("%");
  if (zone !== -1) ip = ip.slice(0, zone);

  if (!net.isIPv6(ip)) return ip;
  const canonical = new URL(`http://[${ip}]/`).hostname.slice(1, -1);
  if (canonical.startsWith("::ffff:")) {
    const mapped = hexPairToIpv4(canonical.slice(7));
    if (mapped) return mapped;
  }
  return canonical;
}

function hexPairToIpv4(tail) {
  const parts = tail.split(":");
  if (parts.length !== 2) return null;
  const high = parseInt(parts[0], 16);
  const low = parseInt(parts[1], 16);
  if (!Number.isInteger(high) || !Number.isInteger(low)) return null;
  return [high >> 8, high & 255, low >> 8, low & 255].join(".");
}

/** Expands a canonical IPv6 address into its eight 16-bit groups. */
function ipv6Groups(ip) {
  const [head, tail = ""] = ip.split("::");
  const headGroups = head ? head.split(":") : [];
  const tailGroups = ip.includes("::") ? (tail ? tail.split(":") : []) : [];
  const fill = ip.includes("::") ? 8 - headGroups.length - tailGroups.length : 0;
  return [...headGroups, ...Array(fill).fill("0"), ...tailGroups].map((group) => parseInt(group, 16));
}

function groupsToIpv4(high, low) {
  return [high >> 8, high & 255, low >> 8, low & 255].join(".");
}

/**
 * IPv4 addresses reachable through translation prefixes: NAT64 (64:ff9b::/96,
 * 64:ff9b:1::/48), 6to4 (2002::/16) and IPv4-compatible (::/96). A gateway on these
 * prefixes forwards to the embedded IPv4 host, so blocks must apply to it too.
 */
function embeddedIpv4(input) {
  const ip = normalizeIp(input);
  if (!net.isIPv6(ip)) return null;
  const groups = ipv6Groups(ip);
  if (groups.length !== 8 || groups.some((group) => !Number.isInteger(group))) return null;

  const zeros = (from, to) => groups.slice(from, to).every((group) => group === 0);
  if (groups[0] === 0x64 && groups[1] === 0xff9b && zeros(2, 6)) return groupsToIpv4(groups[6], groups[7]);
  if (groups[0] === 0x64 && groups[1] === 0xff9b && groups[2] === 1) return groupsToIpv4(groups[6], groups[7]);
  if (groups[0] === 0x2002) return groupsToIpv4(groups[1], groups[2]);
  // ::ffff:0:0:0/96 (SIIT IPv4-translated addresses)
  if (zeros(0, 4) && groups[4] === 0xffff && groups[5] === 0) return groupsToIpv4(groups[6], groups[7]);
  if (zeros(0, 6) && (groups[6] !== 0 || groups[7] > 1)) return groupsToIpv4(groups[6], groups[7]);
  return null;
}

function ipFamily(ip) {
  if (net.isIPv4(ip)) return "ipv4";
  if (net.isIPv6(ip)) return "ipv6";
  return null;
}

/** Parses "10.0.0.0/8", "2001:db8::/32" or a bare address into {address, prefix, family}. */
function parseCidr(value) {
  const [rawAddress, rawPrefix] = String(value).trim().split("/");
  const address = normalizeIp(rawAddress);
  const family = ipFamily(address);
  if (!family) return null;

  const maxPrefix = family === "ipv4" ? 32 : 128;
  const prefix = rawPrefix === undefined ? maxPrefix : Number(rawPrefix);
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > maxPrefix) return null;
  return { address, prefix, family };
}

function buildBlockList(cidrs) {
  const list = new net.BlockList();
  for (const cidr of cidrs) {
    list.addSubnet(cidr.address, cidr.prefix, cidr.family);
  }
  return list;
}

function blockListHas(list, ip) {
  const address = normalizeIp(ip);
  const family = ipFamily(address);
  return family ? list.check(address, family) : false;
}

module.exports = { normalizeIp, embeddedIpv4, ipFamily, parseCidr, buildBlockList, blockListHas };
