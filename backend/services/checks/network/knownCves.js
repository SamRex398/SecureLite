const { defineCheck } = require("../framework");
const { matchCves } = require("../../vulnerabilities/cveMatcher");

module.exports = defineCheck({
  id: "known-cves",
  name: "Known CVEs for detected service versions",
  description: "Matches banner-derived product versions against the local CVE dataset.",
  phase: "checks",
  intensity: "passive",
  targetKinds: ["network"],
  cwe: "CWE-1104",
  owasp: "A06:2021 Vulnerable and Outdated Components",
  async run(ctx) {
    const services = ctx.shared.get("services") || [];
    for (const service of services) {
      for (const entry of matchCves(service)) {
        ctx.report({
          type: "cve",
          key: `${entry.cve}:${service.port}`,
          title: `${entry.cve}: ${entry.title}`,
          severity: entry.severity,
          // Versions come from banners and distro back-ports are not considered yet.
          confidence: "tentative",
          endpoint: `${ctx.target.host}:${service.port}`,
          description: entry.description || "",
          evidence: `${service.product} ${service.version} identified from the service banner.`,
          remediation: entry.fix || "Upgrade the affected software to a fixed version.",
          references: [`https://nvd.nist.gov/vuln/detail/${entry.cve}`],
        });
      }
    }
  },
});
