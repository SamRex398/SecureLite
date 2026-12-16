// Regression tests for the bypasses found in the Phase 1 security review (H1-H4, M1).
const test = require("node:test");
const assert = require("node:assert/strict");
const { ScopeGuard } = require("../services/scope/scopeGuard");
const { HardBlockList } = require("../services/scope/hardBlocks");
const { normalizeIp, embeddedIpv4 } = require("../services/scope/ipUtils");
const { loadEnv } = require("../config/env");
const { scopeFrom, fakeResolver } = require("./helpers/stack");
const { ScopeViolationError } = require("../utils/errors");

const noDns = { lookup: async () => [], resolveSrv: async () => [] };

test("alternative IPv6 spellings canonicalise to one form", () => {
  assert.equal(normalizeIp("fd12:0::5"), "fd12::5");
  assert.equal(normalizeIp("fd12:0:0:0:0:0:0:5"), "fd12::5");
  assert.equal(normalizeIp("0:0:0:0:0:ffff:a00:5"), "10.0.0.5");
  assert.equal(normalizeIp("0::ffff:a00:5"), "10.0.0.5");
  assert.equal(embeddedIpv4("64:ff9b::a9fe:a9fe"), "169.254.169.254");
  assert.equal(embeddedIpv4("2002:a9fe:a9fe::1"), "169.254.169.254");
  assert.equal(embeddedIpv4("::ffff:0:a00:7"), "10.0.0.7");
  assert.equal(embeddedIpv4("2001:db8::1"), null);
});

test("H1: infrastructure blocks cannot be bypassed by respelling the address", async () => {
  const hardBlocks = new HardBlockList();
  await hardBlocks.loadInfrastructure(["10.0.0.5", "fd12::5"], noDns);
  const g = new ScopeGuard({ scope: scopeFrom({ include: ["10.0.0.0/8", "fd12::/16"] }), hardBlocks, resolve: fakeResolver({}) });
  for (const spelling of ["0:0:0:0:0:ffff:a00:5", "0::ffff:a00:5", "fd12:0::5", "fd12:0:0:0:0:0:0:5", "64:ff9b::a00:5"]) {
    await assert.rejects(g.pinHost(spelling), /infrastructure/, spelling);
  }
});

test("H1: infrastructure CIDRs (scanner VPC, Docker bridge) are blocked", async () => {
  const hardBlocks = new HardBlockList();
  hardBlocks.addInfraCidrs(["172.17.0.0/16"]);
  const g = new ScopeGuard({ scope: scopeFrom({ include: ["172.16.0.0/12"] }), hardBlocks, resolve: fakeResolver({}) });
  await assert.rejects(g.pinHost("172.17.0.1"), /infrastructure/);
  assert.throws(() => hardBlocks.addInfraCidrs(["not-a-cidr"]), /INFRA_BLOCKED_CIDRS/);
});

test("H2: a name in scope may not resolve to private ranges without a CIDR include", async () => {
  const table = {
    "x.client.com": "172.17.0.1",
    "v6.client.com": "fd00::1",
    "nat.client.com": "64:ff9b::a00:1",
    "siit.client.com": "::ffff:0:a00:7",
    "sitelocal.client.com": "fec0::1",
  };
  const byName = new ScopeGuard({ scope: scopeFrom({ include: ["*.client.com"] }), hardBlocks: new HardBlockList(), resolve: fakeResolver(table) });
  await assert.rejects(byName.pinHost("x.client.com"), ScopeViolationError);
  await assert.rejects(byName.pinHost("v6.client.com"), ScopeViolationError);
  await assert.rejects(byName.pinHost("nat.client.com"), ScopeViolationError);
  await assert.rejects(byName.pinHost("siit.client.com"), ScopeViolationError);
  await assert.rejects(byName.pinHost("sitelocal.client.com"), ScopeViolationError);

  const withCidr = new ScopeGuard({ scope: scopeFrom({ include: ["*.client.com", "172.16.0.0/12"] }), hardBlocks: new HardBlockList(), resolve: fakeResolver(table) });
  assert.equal((await withCidr.pinHost("x.client.com")).address, "172.17.0.1");
});

test("H2/M1: Azure WireServer and NAT64/6to4 forms of metadata are permanently blocked", async () => {
  const g = new ScopeGuard({ scope: scopeFrom({ include: ["0.0.0.0/0", "::/0"] }), hardBlocks: new HardBlockList(), resolve: fakeResolver({}) });
  for (const address of ["168.63.129.16", "64:ff9b::a9fe:a9fe", "2002:a9fe:a9fe::1", "64:ff9b:1::a9fe:a9fe"]) {
    await assert.rejects(g.pinHost(address), /permanently blocked/, address);
  }
});

test("H3: exclusions survive trailing dots, percent-encoding and repeated slashes", () => {
  const g = new ScopeGuard({
    scope: scopeFrom({ include: ["*.client.com", "203.0.113.0/24"], exclude: ["admin.client.com", "https://app.client.com/admin/"] }),
    hardBlocks: new HardBlockList(),
    resolve: fakeResolver({}),
  });
  for (const url of [
    "https://admin.client.com./",
    "https://app.client.com./admin/x",
    "https://app.client.com/%61dmin/",
    "https://app.client.com//admin/",
    "https://app.client.com/admin%2fx",
    "https://app.client.com/ADMIN/",
    "https://app.client.com/x/..%2fadmin/",
    "https://app.client.com/admin;x/y",
    "https://app.client.com/admin..;/",
    "https://app.client.com/x/..;/admin/",
    "https://app.client.com/%2561dmin/",
  ]) {
    assert.throws(() => g.checkUrl(url), /explicitly out of scope/, url);
  }
  assert.doesNotThrow(() => g.checkUrl("https://app.client.com/administrator"));
});

test("H4: binding beyond loopback requires an API IP allowlist, whatever NODE_ENV says", () => {
  const base = { MONGO_URL: "mongodb://db:27017/x", API_KEYS: "ops:abcdefghijklmnopqrstuvwxyz012345" };
  assert.throws(() => loadEnv({ ...base, NODE_ENV: "production", HOST: "0.0.0.0" }), /API_IP_ALLOWLIST/);
  assert.throws(() => loadEnv({ ...base, HOST: "0.0.0.0" }), /API_IP_ALLOWLIST/);
  assert.throws(() => loadEnv({ ...base, HOST: "::" }), /API_IP_ALLOWLIST/);
  assert.doesNotThrow(() => loadEnv({ ...base, HOST: "0.0.0.0", API_IP_ALLOWLIST: "10.8.0.0/16" }));
  assert.doesNotThrow(() => loadEnv(base), "default bind is loopback");
});
