/**
 * End-to-end flow against a real MongoDB (set MONGO_TEST_URL; skipped otherwise):
 * engagement → authorization → API auth/validation/policy → scan execution →
 * finding lifecycle (new, persisting, fixed, regressed) → triage → reports →
 * audit chain integrity.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");

const MONGO_TEST_URL = process.env.MONGO_TEST_URL;
const skip = MONGO_TEST_URL ? false : "MONGO_TEST_URL not set";

const API_KEY = "integration-test-key-0123456789";
const PDF = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");

test("full scan workflow", { skip, timeout: 120_000 }, async (t) => {
  const { createApp } = require("../../app");
  const { closeQueue } = require("../../jobs/scanQueue");
  const Scan = require("../../models/Scan");
  const Finding = require("../../models/Finding");
  const AuditEvent = require("../../models/AuditEvent");
  const { executeScan } = require("../../services/scanExecutor");
  const { verifyAuditChain } = require("../../services/audit/auditLog");
  const { setKillSwitch } = require("../../services/scanControl");
  const { env } = require("../../config/env");
  const { startVulnerableLab, startHardenedLab } = require("../helpers/labServers");
  const { testHardBlocks } = require("../helpers/stack");

  const dbName = `securelite_test_${Date.now()}`;
  await mongoose.connect(MONGO_TEST_URL, { dbName });
  env.SHARE_LINK_SECRET = "s".repeat(48);

  const app = createApp({ ...env, apiKeys: [{ id: "itest", secret: API_KEY }], AUTH_DISABLED: false, API_IP_ALLOWLIST: [] });
  const server = await new Promise((resolve) => {
    const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = (path, { method = "GET", body, key = API_KEY, headers = {} } = {}) =>
    fetch(`${base}${path}`, {
      method,
      headers: { ...(key ? { "X-API-Key": key } : {}), ...(body && !Buffer.isBuffer(body) ? { "Content-Type": "application/json" } : {}), ...headers },
      body: body ? (Buffer.isBuffer(body) ? body : JSON.stringify(body)) : undefined,
    });

  const vulnerable = await startVulnerableLab();
  const hardened = await startHardenedLab();
  const hardBlocks = testHardBlocks();

  t.after(async () => {
    await vulnerable.close();
    await hardened.close();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await closeQueue();
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  await t.test("API is protected and validates input", async () => {
    assert.equal((await call("/health", { key: null })).status, 200);
    assert.equal((await call("/engagements", { key: null })).status, 401);
    assert.equal((await call("/engagements", { key: "wrong-key-wrong-key-wrong" })).status, 401);
    const unknownField = await call("/engagements", { method: "POST", body: { name: "x", isAdmin: true } });
    assert.equal(unknownField.status, 400);
  });

  const now = Date.now();
  const created = await call("/engagements", {
    method: "POST",
    body: {
      name: "Integration engagement",
      clientName: "Lab Client",
      scope: { include: ["127.0.0.1/32"], exclude: [] },
      testingWindow: { start: new Date(now - 3600_000).toISOString(), end: new Date(now + 86_400_000).toISOString() },
      allowedIntensity: "safe-active",
      rateLimits: { requestsPerSecond: 100, maxConcurrencyPerHost: 5 },
    },
  });
  assert.equal(created.status, 201);
  const engagement = (await created.json()).data;

  await t.test("scans need an authorization letter, a valid PDF and an in-scope target", async () => {
    const noLetter = await call("/scan", { method: "POST", body: { engagementId: engagement.id, target: "http://127.0.0.1/" } });
    assert.equal(noLetter.status, 422);
    assert.equal((await noLetter.json()).code, "authorization_missing");

    const notPdf = await call(`/engagements/${engagement.id}/authorization`, { method: "POST", body: Buffer.from("MZ fake exe"), headers: { "Content-Type": "application/pdf" } });
    assert.equal(notPdf.status, 400);
    const pdf = await call(`/engagements/${engagement.id}/authorization`, { method: "POST", body: PDF, headers: { "Content-Type": "application/pdf", "X-File-Name": "letter.pdf" } });
    assert.equal(pdf.status, 201);

    const outOfScope = await call("/scan", { method: "POST", body: { engagementId: engagement.id, target: "http://10.0.0.1/" } });
    assert.equal(outOfScope.status, 403, "scope is checked before anything is queued");
    const tooIntense = await call("/scan", { method: "POST", body: { engagementId: engagement.id, target: "http://127.0.0.1/", intensity: "intrusive" } });
    assert.equal(tooIntense.status, 422);

    await setKillSwitch({ engaged: true, reason: "test", actor: "itest" });
    const killed = await call("/scan", { method: "POST", body: { engagementId: engagement.id, target: "http://127.0.0.1/" } });
    assert.equal((await killed.json()).code, "kill_switch");
    await setKillSwitch({ engaged: false, actor: "itest" });
  });

  async function scanTarget(port) {
    const scan = await Scan.create({
      engagementId: engagement.id,
      target: `http://127.0.0.1:${port}/?q=hello&id=1`,
      normalizedTarget: `http://127.0.0.1:${port}/?q=hello&id=1`,
      targetType: "url",
      host: "127.0.0.1",
      scanMode: "web",
      intensity: "safe-active",
      captureHar: true,
    });
    const result = await executeScan(String(scan._id), { hardBlocks });
    assert.equal(result.status, "done");
    return Scan.findById(scan._id);
  }

  let firstScan;
  await t.test("finding lifecycle: new → persisting → fixed → regressed", async () => {
    firstScan = await scanTarget(vulnerable.port);
    assert.ok(firstScan.findings.length >= 8);
    assert.ok(firstScan.findings.every((finding) => finding.lifecycle === "new"));
    assert.equal(firstScan.report.riskBand, "Critical", "exposed .env is confirmed critical");
    assert.ok(firstScan.harEvidenceId);

    const second = await scanTarget(vulnerable.port);
    assert.ok(second.findings.every((finding) => finding.lifecycle === "persisting"));

    const fixedScan = await scanTarget(hardened.port);
    assert.ok(fixedScan.report.lifecycleCounts.fixed >= 5);
    const envFinding = await Finding.findOne({ engagementId: engagement.id, checkId: "sensitive-files" });
    assert.equal(envFinding.lifecycle.state, "fixed");

    const regressed = await scanTarget(vulnerable.port);
    assert.ok(regressed.findings.some((finding) => finding.lifecycle === "regressed"));
  });

  await t.test("triage carries across scans and rescoring follows it", async () => {
    const latest = await Scan.findOne({ engagementId: engagement.id }).sort({ createdAt: -1 });
    const critical = latest.findings.find((finding) => finding.severity === "critical");
    const response = await call(`/findings/${critical.findingId}/triage`, {
      method: "PATCH",
      body: { state: "accepted_risk", reason: "Lab file, not real secrets", owner: "lead", expiresAt: null },
    });
    assert.equal(response.status, 200);
    const rescored = await Scan.findById(latest._id);
    assert.notEqual(rescored.report.riskBand, "Critical");

    const missingReason = await call(`/findings/${critical.findingId}/triage`, { method: "PATCH", body: { state: "false_positive" } });
    assert.equal(missingReason.status, 400);
  });

  await t.test("reports: escaped HTML with CSP, PDF, CSV, share links", async () => {
    const id = String(firstScan._id);
    const html = await call(`/scan/${id}/report.html`);
    assert.equal(html.status, 200);
    assert.match(html.headers.get("content-security-policy"), /default-src 'none'/);
    assert.ok(!(await html.text()).includes("<script"));

    const pdf = await call(`/scan/${id}/report.pdf`);
    assert.equal(pdf.headers.get("content-type"), "application/pdf");
    const locked = await call(`/scan/${id}/report.pdf`, { method: "POST", body: { password: "long-enough-password" } });
    assert.ok(Buffer.from(await locked.arrayBuffer()).toString("latin1").includes("/Encrypt"));

    const csv = await call(`/scan/${id}/report.csv`);
    assert.match(await csv.text(), /^severity,confidence/);

    const share = await (await call(`/scan/${id}/share`, { method: "POST", body: { format: "json", ttlMinutes: 5 } })).json();
    const shared = await call(share.data.path, { key: null });
    assert.equal(shared.status, 200);
    assert.equal((await call(`${share.data.path}x`, { key: null })).status, 404);

    const har = await call(`/scan/${id}/har`);
    assert.equal((await har.json()).log.version, "1.2");
  });

  await t.test("audit chain is intact and immutable", async () => {
    const verdict = await verifyAuditChain();
    assert.equal(verdict.valid, true, JSON.stringify(verdict));
    assert.ok(verdict.checked > 20);
    await assert.rejects(AuditEvent.updateOne({ seq: 1 }, { $set: { action: "tampered" } }), /immutable/);
    await assert.rejects(AuditEvent.deleteMany({}), /immutable/);
    const scanEvents = await (await call(`/audit?scanId=${firstScan._id}`)).json();
    assert.ok(scanEvents.data.some((event) => event.action === "scan.completed"));
  });
});
