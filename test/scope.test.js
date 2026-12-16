const test = require("node:test");
const assert = require("node:assert/strict");
const { parseScopeEntry } = require("../services/scope/scopeEntries");
const { ScopeGuard } = require("../services/scope/scopeGuard");
const { HardBlockList } = require("../services/scope/hardBlocks");
const { normalizeIp } = require("../services/scope/ipUtils");
const { scopeFrom, fakeResolver } = require("./helpers/stack");
const { ScopeViolationError, ScanAbortedError } = require("../utils/errors");

function guard(scope, table = {}, extra = {}) {
  return new ScopeGuard({ scope: scopeFrom(scope), hardBlocks: new HardBlockList(), resolve: fakeResolver(table), ...extra });
}

test("scope entries are classified", () => {
  assert.equal(parseScopeEntry("*.client.com").kind, "domain");
  assert.equal(parseScopeEntry("*.client.com").includeSubdomains, true);
  assert.equal(parseScopeEntry("client.com").includeSubdomains, false);
  assert.equal(parseScopeEntry("https://app.client.com/api/").kind, "url_prefix");
  assert.equal(parseScopeEntry("10.0.0.0/8").kind, "cidr");
  assert.equal(parseScopeEntry("2001:db8::/32").family, "ipv6");
  assert.ok(parseScopeEntry("not a host!").error);
  assert.ok(parseScopeEntry("10.0.0.0/33").error);
});

test("IPv4-mapped IPv6 addresses normalise to IPv4", () => {
  assert.equal(normalizeIp("::ffff:127.0.0.1"), "127.0.0.1");
  assert.equal(normalizeIp("::ffff:7f00:1"), "127.0.0.1");
  assert.equal(normalizeIp("[::1]"), "::1");
});

test("domain scope allows the apex and, with a wildcard, subdomains only", async () => {
  const exact = guard({ include: ["client.com"] }, { "client.com": "93.184.216.34", "www.client.com": "93.184.216.34" });
  assert.equal((await exact.pinUrl("https://client.com/")).address, "93.184.216.34");
  await assert.rejects(exact.pinUrl("https://www.client.com/"), ScopeViolationError);

  const wildcard = guard({ include: ["*.client.com"] }, { "a.b.client.com": "93.184.216.34", "evilclient.com": "93.184.216.34" });
  assert.ok(await wildcard.pinUrl("https://a.b.client.com/"));
  await assert.rejects(wildcard.pinUrl("https://evilclient.com/"), ScopeViolationError);
});

test("URL prefixes match on path segment boundaries and exclusions win", async () => {
  const g = guard({ include: ["https://app.client.com/app/"], exclude: ["https://app.client.com/app/admin/"] }, { "app.client.com": "93.184.216.34" });
  assert.ok(await g.pinUrl("https://app.client.com/app/page"));
  await assert.rejects(g.pinUrl("https://app.client.com/application"), ScopeViolationError);
  await assert.rejects(g.pinUrl("https://app.client.com/app/admin/users"), ScopeViolationError);
  await assert.rejects(g.pinUrl("http://app.client.com/app/page"), ScopeViolationError);
});

test("private ranges are allowed when the engagement lists them (internal tests)", async () => {
  const g = guard({ include: ["10.20.0.0/16"] }, { "intranet.corp": "10.20.1.5" });
  assert.equal((await g.pinUrl("http://10.20.3.4/")).address, "10.20.3.4");
  assert.equal((await g.pinUrl("http://intranet.corp/")).address, "10.20.1.5");
  await assert.rejects(g.pinUrl("http://10.21.0.1/"), ScopeViolationError);
});

test("metadata, loopback and link-local are blocked even if the engagement includes them", async () => {
  const g = guard({ include: ["0.0.0.0/0", "::/0", "*.google.internal"] });
  for (const url of [
    "http://169.254.169.254/latest/meta-data/",
    "http://127.0.0.1/",
    "http://[::1]/",
    "http://[::ffff:127.0.0.1]/",
    "http://[fd00:ec2::254]/",
    "http://metadata.google.internal/",
    "http://localhost/",
    "http://0.0.0.0/",
  ]) {
    await assert.rejects(g.pinUrl(url), ScopeViolationError, url);
  }
});

test("a name resolving to any blocked address is refused entirely (rebinding defence)", async () => {
  const g = guard({ include: ["*.attacker.com"] }, { "x.attacker.com": ["93.184.216.34", "169.254.169.254"] });
  await assert.rejects(g.pinUrl("http://x.attacker.com/"), /permanently blocked/);
});

test("SecureLite's own infrastructure is blocked", async () => {
  const hardBlocks = new HardBlockList();
  await hardBlocks.loadInfrastructure(["db.securelite.internal"], { lookup: async () => [{ address: "10.9.9.9", family: 4 }], resolveSrv: async () => [] });
  const g = new ScopeGuard({ scope: scopeFrom({ include: ["10.0.0.0/8"] }), hardBlocks, resolve: fakeResolver({}) });
  await assert.rejects(g.pinUrl("http://10.9.9.9:27017/"), /infrastructure/);
  await assert.rejects(g.pinUrl("http://db.securelite.internal/"), /infrastructure/);
});

test("credentials in URLs and non-http protocols are refused", async () => {
  const g = guard({ include: ["client.com"] }, { "client.com": "93.184.216.34" });
  await assert.rejects(g.pinUrl("https://user:pass@client.com/"), ScopeViolationError);
  await assert.rejects(g.pinUrl("ftp://client.com/"), ScopeViolationError);
  await assert.rejects(g.pinUrl("file:///etc/passwd"), ScopeViolationError);
});

test("the testing window is enforced", async () => {
  const past = { start: new Date("2020-01-01"), end: new Date("2020-01-02") };
  const g = guard({ include: ["client.com"] }, { "client.com": "93.184.216.34" }, { testingWindow: past });
  await assert.rejects(g.pinUrl("https://client.com/"), ScanAbortedError);
});

test("IPv6 targets work inside an IPv6 scope", async () => {
  const g = guard({ include: ["2001:db8::/32"] });
  assert.equal((await g.pinUrl("http://[2001:db8::10]/")).address, "2001:db8::10");
  await assert.rejects(g.pinUrl("http://[2001:db9::10]/"), ScopeViolationError);
});

test("IP-literal targets are decided at name level without DNS", () => {
  const g = guard({ include: ["10.20.0.0/16"], exclude: ["10.20.9.0/24"] });
  assert.ok(g.checkUrl("http://10.20.1.1/"));
  assert.throws(() => g.checkUrl("http://10.30.1.1/"), ScopeViolationError);
  assert.throws(() => g.checkUrl("http://10.20.9.5/"), ScopeViolationError);
  assert.throws(() => g.checkUrl("http://169.254.169.254/"), ScopeViolationError);
});
