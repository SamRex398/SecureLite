const { SEVERITY_ORDER } = require("../scoring/riskScoring");

/** Unique remediation steps for open findings, most severe first. */
function buildRecommendations(findings = []) {
  const ordered = findings
    .filter((finding) => (finding.triage || "open") === "open")
    .sort((a, b) => SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity));
  return [...new Set(ordered.map((finding) => finding.remediation).filter(Boolean))];
}

module.exports = { buildRecommendations };
