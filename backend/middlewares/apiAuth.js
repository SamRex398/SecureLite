const net = require("net");
const { UnauthorizedError, AppError } = require("../utils/errors");
const { safeEqual } = require("../utils/helpers");

function buildIpAllowlist(cidrs) {
  if (!cidrs.length) return null;
  const list = new net.BlockList();
  for (const entry of cidrs) {
    const [address, prefix] = entry.split("/");
    const family = net.isIPv6(address) ? "ipv6" : "ipv4";
    if (prefix) list.addSubnet(address, Number(prefix), family);
    else list.addAddress(address, family);
  }
  return list;
}

function normalizeClientIp(ip = "") {
  return ip.startsWith("::ffff:") ? ip.slice(7) : ip;
}

/**
 * Protects the API (there are no user accounts yet): a shared API key in the
 * X-API-Key header, optionally combined with a source-IP allowlist.
 */
function createApiAuth({ apiKeys, ipAllowlist = [], disabled = false }) {
  const allowlist = buildIpAllowlist(ipAllowlist);

  return (req, _res, next) => {
    if (allowlist) {
      const ip = normalizeClientIp(req.ip);
      const family = net.isIPv6(ip) ? "ipv6" : "ipv4";
      if (!net.isIP(ip) || !allowlist.check(ip, family)) {
        return next(new AppError("Source address not allowed", { status: 403, code: "ip_not_allowed" }));
      }
    }

    if (disabled) {
      req.auth = { keyId: "local-dev" };
      return next();
    }

    const presented = req.get("x-api-key");
    if (!presented) return next(new UnauthorizedError());

    // Compare against every key so timing does not reveal which id matched.
    let matched = null;
    for (const key of apiKeys) {
      if (safeEqual(presented, key.secret) && !matched) matched = key;
    }
    if (!matched) return next(new UnauthorizedError("Invalid API key"));

    req.auth = { keyId: matched.id };
    return next();
  };
}

module.exports = { createApiAuth };
