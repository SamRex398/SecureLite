/**
 * The list of installed checks. Adding a check means adding a module here;
 * the runner discovers metadata (phase, intensity, target kinds) from it.
 */
const checks = [
  require("./network/portDiscovery"),
  require("./network/serviceDetection"),
  require("./network/exposedServices"),
  require("./network/knownCves"),
  require("./web/securityHeaders"),
  require("./web/cookieFlags"),
  require("./web/httpsEnforcement"),
  require("./web/tlsCertificate"),
  require("./web/sensitivePaths"),
  require("./web/directoryListing"),
  require("./web/reflectedInput"),
  require("./web/sqlInjectionError"),
  require("./web/openRedirect"),
];

const ids = new Set();
for (const check of checks) {
  if (ids.has(check.id)) throw new Error(`Duplicate check id ${check.id}`);
  ids.add(check.id);
}

function listChecks() {
  return checks;
}

function describeChecks() {
  return checks.map((check) => ({
    id: check.id,
    name: check.name,
    description: check.description,
    phase: check.phase,
    intensity: check.intensity,
    targetKinds: check.targetKinds,
    cwe: check.cwe || "",
    owasp: check.owasp || "",
    verifies: Boolean(check.verify),
  }));
}

module.exports = { listChecks, describeChecks };
