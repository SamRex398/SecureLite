/**
 * Builds the guarded scanning stack for tests. Loopback is removed from the
 * hard-block list (and only in tests) so local lab servers can be scanned;
 * every other permanent block stays in force.
 */
const { HardBlockList, ALWAYS_BLOCKED_CIDRS } = require("../../services/scope/hardBlocks");
const { parseScopeEntries } = require("../../services/scope/scopeEntries");
const { ScopeGuard } = require("../../services/scope/scopeGuard");
const { HostThrottle } = require("../../services/http/hostThrottle");
const { HarRecorder } = require("../../services/http/harRecorder");
const { GuardedHttpClient } = require("../../services/http/guardedClient");
const { GuardedNet } = require("../../services/net/guardedNet");
const { createLogger } = require("../../utils/logger");

function testHardBlocks() {
  return new HardBlockList({ blockedCidrs: ALWAYS_BLOCKED_CIDRS.filter((cidr) => cidr.address !== "127.0.0.0") });
}

function scopeFrom({ include, exclude = [] }) {
  const parsedInclude = parseScopeEntries(include);
  const parsedExclude = parseScopeEntries(exclude);
  if (parsedInclude.errors.length || parsedExclude.errors.length) {
    throw new Error([...parsedInclude.errors, ...parsedExclude.errors].join("; "));
  }
  return { include: parsedInclude.entries, exclude: parsedExclude.entries };
}

/** Resolver that maps fixed test hostnames to addresses (no real DNS in unit tests). */
function fakeResolver(table) {
  return async (host) => {
    const entry = table[host];
    if (!entry) {
      const error = new Error(`ENOTFOUND ${host}`);
      error.code = "ENOTFOUND";
      throw error;
    }
    return (Array.isArray(entry) ? entry : [entry]).map((address) => ({ address, family: address.includes(":") ? 6 : 4 }));
  };
}

const quietLog = createLogger({ test: true }, "error");
const noControl = { checkpoint: async () => {} };

function buildStack({ include, exclude, resolve, hardBlocks = testHardBlocks(), throttle, recorder, control = noControl, maxRequests, window } = {}) {
  const scopeGuard = new ScopeGuard({
    scope: scopeFrom({ include, exclude }),
    hardBlocks,
    resolve: resolve || fakeResolver({}),
    testingWindow: window || {},
  });
  const hostThrottle = throttle || new HostThrottle({ requestsPerSecond: 1000, maxConcurrencyPerHost: 10, wait: async () => {} });
  const har = recorder || new HarRecorder({ enabled: true });
  const http = new GuardedHttpClient({ scopeGuard, throttle: hostThrottle, recorder: har, control, timeoutMs: 3000, maxRequests });
  const net = new GuardedNet({ scopeGuard, throttle: hostThrottle, control, timeoutMs: 1500 });
  return { scopeGuard, http, net, throttle: hostThrottle, recorder: har };
}

module.exports = { testHardBlocks, scopeFrom, fakeResolver, buildStack, quietLog, noControl };
