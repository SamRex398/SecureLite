const test = require("node:test");
const assert = require("node:assert/strict");
const { calculateRiskScore } = require("../services/scoring/riskScoring");
const { escapeHtml, maskSecrets, escapeCsvCell } = require("../utils/sanitize");
const { buildHtmlReport } = require("../services/reporting/htmlReportBuilder");
const { buildPdfReport } = require("../services/reporting/pdfReportBuilder");
const { buildCsv } = require("../services/reporting/reportBuilder");
const { createShareToken, verifyShareToken } = require("../services/reporting/shareLinks");
const { env } = require("../config/env");
const { NotFoundError } = require("../utils/errors");

const f = (severity, confidence = "confirmed", triage = "open") => ({ severity, confidence, triage });

test("many low-severity header findings cannot produce a High or Critical band", () => {
  const result = calculateRiskScore(Array.from({ length: 40 }, () => f("low")));
  assert.equal(result.riskBand, "Low");
  assert.ok(result.score >= 70);
});

test("the band follows the most severe open finding", () => {
  assert.equal(calculateRiskScore([f("low"), f("critical")]).riskBand, "Critical");
  assert.equal(calculateRiskScore([]).riskBand, "None");
  assert.equal(calculateRiskScore([f("info")]).riskBand, "None");
});

test("tentative findings count one level lower and triaged findings are excluded", () => {
  assert.equal(calculateRiskScore([f("critical", "tentative")]).riskBand, "High");
  assert.equal(calculateRiskScore([f("critical", "confirmed", "false_positive"), f("medium")]).riskBand, "Medium");
});

test("scores are integers", () => {
  const { score } = calculateRiskScore([f("high"), f("medium"), f("low"), f("low", "tentative")]);
  assert.ok(Number.isInteger(score));
});

test("output encoding and secret masking", () => {
  assert.equal(escapeHtml(`<img src=x onerror="a">`), "&lt;img src=x onerror=&quot;a&quot;&gt;");
  const masked = maskSecrets("password=hunter2 token: abcdefghijkl AKIAABCDEFGHIJKLMNOP");
  assert.ok(!masked.includes("hunter2") && !masked.includes("abcdefghijkl") && !masked.includes("AKIAABCDEFGHIJKLMNOP"));
  assert.equal(escapeCsvCell("=HYPERLINK(1)"), "'=HYPERLINK(1)");
  assert.equal(escapeCsvCell('a,"b"'), '"a,""b"""');
});

const model = {
  id: "abc",
  engagement: { name: "Q4 test", clientName: "<b>Client</b>", scope: { include: ["client.com"], exclude: [] } },
  normalizedTarget: "https://client.com/",
  host: "client.com",
  scanMode: "web",
  intensity: "safe-active",
  score: 55,
  riskBand: "High",
  scoringModel: "posture-v2",
  scoringRationale: ["test"],
  summary: "<script>alert(1)</script>",
  counts: { high: 1 },
  suppressedCount: 0,
  timestamps: { completedAt: new Date() },
  dataSnapshot: "cves.json@test",
  checkResults: { "fake": { status: "issues_found", findings: 1 } },
  findings: [{
    title: `<svg onload=alert(1)>`,
    severity: "high",
    confidence: "confirmed",
    verified: true,
    lifecycle: "new",
    cwe: "CWE-79",
    owasp: "A03",
    endpoint: "https://client.com/?q=<x>",
    affected: ["https://client.com/?q=<x>"],
    evidence: `"><script>steal()</script>`,
    evidenceDetail: { request: "GET /", response: "<script>x</script>" },
    remediation: "encode",
    references: [],
    fingerprint: "f1",
  }],
  recommendations: ["=cmd|' /C calc'!A0"],
  generatedAt: new Date().toISOString(),
};

test("HTML report escapes all attacker-controlled content", () => {
  const html = buildHtmlReport(model);
  assert.ok(!html.includes("<script>"));
  assert.ok(!html.includes("<svg onload"));
  assert.ok(!html.includes("<b>Client</b>"));
  assert.ok(html.includes("&lt;svg onload=alert(1)&gt;"));
});

test("CSV export guards formula injection", () => {
  const csv = buildCsv({ findings: [{ ...model.findings[0], title: "=1+1", remediation: "@SUM(A1)" }] });
  assert.ok(csv.includes("'=1+1"));
  assert.ok(csv.includes("'@SUM(A1)"));
});

test("PDF report renders, and password protection encrypts it", async () => {
  const plain = await buildPdfReport(model);
  assert.equal(plain.subarray(0, 5).toString(), "%PDF-");
  const locked = await buildPdfReport(model, { password: "correct horse battery" });
  assert.ok(locked.toString("latin1").includes("/Encrypt"));
});

test("share tokens verify, and tampered or expired tokens are rejected", () => {
  env.SHARE_LINK_SECRET = "x".repeat(40);
  const { token } = createShareToken({ scanId: "507f1f77bcf86cd799439011", format: "pdf", ttlMinutes: 5 });
  assert.equal(verifyShareToken(token).scanId, "507f1f77bcf86cd799439011");

  const [payload, signature] = token.split(".");
  const forged = Buffer.from(JSON.stringify({ s: "other", f: "pdf", exp: Date.now() + 1e9 })).toString("base64url");
  assert.throws(() => verifyShareToken(`${forged}.${signature}`), NotFoundError);
  assert.throws(() => verifyShareToken(`${payload}.${signature}`, Date.now() + 10 * 60_000), NotFoundError);
});
