const test = require("node:test");
const assert = require("node:assert/strict");
const { defineCheck } = require("../services/checks/framework");
const { runChecks, planChecks } = require("../services/checks/runner");
const { ScanAbortedError, ScopeViolationError } = require("../utils/errors");
const { quietLog, noControl } = require("./helpers/stack");

const target = { baseUrl: "https://client.example/", host: "client.example", scanMode: "web" };

function fakeCheck(overrides) {
  return defineCheck({
    id: "fake",
    name: "Fake check",
    description: "test double",
    phase: "checks",
    intensity: "passive",
    targetKinds: ["web"],
    run: async () => {},
    ...overrides,
  });
}

function finding(key, extra = {}) {
  return { type: "headers", key, title: `Finding ${key}`, severity: "low", endpoint: "https://client.example/", evidence: "seen", remediation: "fix it", ...extra };
}

function run(checks, extra = {}) {
  return runChecks({ checks, target, allowedIntensity: "safe-active", http: {}, net: {}, control: noControl, log: quietLog, ...extra });
}

test("checks above the allowed intensity are skipped with a reason", () => {
  const { selected, skipped } = planChecks(
    [fakeCheck({ id: "a" }), fakeCheck({ id: "b", intensity: "intrusive" }), fakeCheck({ id: "c", targetKinds: ["network"] })],
    { scanMode: "web", allowedIntensity: "safe-active" },
  );
  assert.deepEqual(selected.map((check) => check.id), ["a"]);
  assert.match(skipped.b.reason, /intrusive/);
  assert.equal(skipped.c, undefined, "checks for other target kinds are simply not planned");
});

test("findings with the same root cause are grouped with all affected endpoints", async () => {
  const check = fakeCheck({
    run: async (ctx) => {
      ctx.report(finding("same", { endpoint: "https://client.example/a" }));
      ctx.report(finding("same", { endpoint: "https://client.example/b" }));
      ctx.report(finding("other"));
    },
  });
  const result = await run([check]);
  assert.equal(result.findings.length, 2);
  const grouped = result.findings.find((item) => item.affected.length === 2);
  assert.deepEqual(grouped.affected, ["https://client.example/a", "https://client.example/b"]);
  assert.equal(result.checkResults.fake.status, "issues_found");
});

test("a scope violation marks the check blocked and the scan continues", async () => {
  const blocked = fakeCheck({ id: "blocked", run: async () => { throw new ScopeViolationError("nope"); } });
  const ok = fakeCheck({ id: "ok", run: async (ctx) => ctx.report(finding("k")) });
  const result = await run([blocked, ok]);
  assert.equal(result.checkResults.blocked.status, "blocked");
  assert.equal(result.checkResults.ok.status, "issues_found");
});

test("a check exceeding its timeout is recorded as timeout", async () => {
  const slow = fakeCheck({ id: "slow", timeoutMs: 20, run: () => new Promise((resolve) => setTimeout(resolve, 500)) });
  const result = await run([slow]);
  assert.equal(result.checkResults.slow.status, "timeout");
});

test("an abort stops the whole run", async () => {
  const aborting = fakeCheck({ run: async () => { throw new ScanAbortedError("cancelled by operator"); } });
  await assert.rejects(run([aborting]), ScanAbortedError);
});

test("verification upgrades or downgrades confidence", async () => {
  const check = fakeCheck({
    run: async (ctx) => {
      ctx.report(finding("yes", { confidence: "firm" }));
      ctx.report(finding("no", { confidence: "firm" }));
    },
    verify: async (_ctx, item) => (item.title.endsWith("yes") ? "confirmed" : "not_reproduced"),
  });
  const result = await run([check]);
  const byTitle = Object.fromEntries(result.findings.map((item) => [item.title, item]));
  assert.equal(byTitle["Finding yes"].confidence, "confirmed");
  assert.equal(byTitle["Finding yes"].verified, true);
  assert.equal(byTitle["Finding no"].confidence, "tentative");
});

test("resumed runs skip checks already completed and keep their findings", async () => {
  let ran = false;
  const check = fakeCheck({ run: async () => { ran = true; } });
  const previous = (await run([fakeCheck({ run: async (ctx) => ctx.report(finding("old")) })])).findings;
  const result = await run([check], { completedCheckIds: new Set(["fake"]), previousFindings: previous });
  assert.equal(ran, false);
  assert.equal(result.checkResults.fake.status, "resumed");
  assert.equal(result.findings.length, 1);
});

test("fingerprints are stable across runs", async () => {
  const check = fakeCheck({ run: async (ctx) => ctx.report(finding("stable")) });
  const [first] = (await run([check])).findings;
  const [second] = (await run([check])).findings;
  assert.equal(first.fingerprint, second.fingerprint);
});
