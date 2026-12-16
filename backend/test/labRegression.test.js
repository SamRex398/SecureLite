/**
 * Lab regression: the vulnerable lab must produce exactly the expected
 * findings, and the hardened lab must produce no false positives.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const { startVulnerableLab, startHardenedLab } = require("./helpers/labServers");
const { buildStack, quietLog, noControl } = require("./helpers/stack");
const { runChecks } = require("../services/checks/runner");
const { listChecks } = require("../services/checks/registry");

async function scanLab(lab, path = "/") {
  const { http, net } = buildStack({ include: ["127.0.0.1/32"] });
  const result = await runChecks({
    checks: listChecks(),
    target: { baseUrl: `http://127.0.0.1:${lab.port}${path}`, host: "127.0.0.1", scanMode: "web" },
    allowedIntensity: "safe-active",
    http,
    net,
    control: noControl,
    log: quietLog,
  });
  return result;
}

test("vulnerable lab: every expected finding, verified where a replay exists", async () => {
  const lab = await startVulnerableLab();
  try {
    const result = await scanLab(lab, "/?q=hello&id=1");
    const titles = result.findings.map((finding) => `${finding.checkId} | ${finding.title} | ${finding.confidence}`).sort();
    const has = (checkId, pattern, confidence) =>
      assert.ok(
        result.findings.some((finding) => finding.checkId === checkId && pattern.test(finding.title) && (!confidence || finding.confidence === confidence)),
        `missing ${checkId} ${pattern} ${confidence || ""}\nfound:\n${titles.join("\n")}`,
      );

    has("sensitive-files", /\.env/, "confirmed");
    has("sensitive-files", /Git repository/, "confirmed");
    has("directory-listing", /Directory listing/, "confirmed");
    has("sqli-error-based", /"id".*MySQL/, "confirmed");
    has("open-redirect", /"next"/, "confirmed");
    has("reflected-input", /XSS candidate in parameter "q"/, "firm");
    has("security-headers", /Content-Security-Policy header is missing/);
    has("security-headers", /clickjacking/);
    has("security-headers", /versions disclosed/);
    has("cookie-flags", /lacks HttpOnly/);
    has("https-enforcement", /not available over HTTPS/);

    assert.ok(!result.findings.some((finding) => finding.checkId === "sqli-error-based" && /"q"/.test(finding.title)), "q is not injectable");
    assert.equal(result.checkResults["tls-certificate"].status, "passed", "TLS check is a no-op on http targets");
  } finally {
    await lab.close();
  }
});

test("hardened lab: no false positives", async () => {
  const lab = await startHardenedLab();
  try {
    const result = await scanLab(lab, "/?q=hello&id=1");
    const unexpected = result.findings.filter((finding) => !(finding.checkId === "https-enforcement" && /not available over HTTPS/.test(finding.title)));
    assert.deepEqual(unexpected.map((finding) => `${finding.checkId}: ${finding.title}`), []);
    for (const [checkId, outcome] of Object.entries(result.checkResults)) {
      assert.ok(!["error", "timeout"].includes(outcome.status), `${checkId} ended with ${outcome.status}: ${outcome.error || ""}`);
    }
  } finally {
    await lab.close();
  }
});
