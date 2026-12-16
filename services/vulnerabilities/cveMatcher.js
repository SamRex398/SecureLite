/**
 * Exact product+version lookup in the bundled dataset. This is a stopgap:
 * roadmap section 8 replaces it with a mirrored NVD/OSV database, CPE
 * normalisation, version-range logic and distro back-port awareness.
 */
const cveDataset = require("../../data/cves.json");

const SEVERITIES = new Set(["critical", "high", "medium", "low", "info"]);

function matchCves(service = {}) {
  const product = String(service.product || "").trim();
  const version = String(service.version || "").trim();
  if (!product || !version) return [];

  return (cveDataset[`${product} ${version}`] || [])
    .filter((entry) => /^CVE-\d{4}-\d+$/.test(entry.cve))
    .map((entry) => ({ ...entry, severity: SEVERITIES.has(entry.severity) ? entry.severity : "medium" }));
}

module.exports = { matchCves };
