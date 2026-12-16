/**
 * Check plugin contract. A check is a plain module that declares what it is
 * (id, CWE, OWASP category, intensity, phase, target kinds) and implements
 * `run(ctx)`; optionally `verify(ctx, finding)` to confirm a finding by replay.
 */
const { z } = require("zod");
const { sha256 } = require("../../utils/helpers");
const { maskSecrets, truncate } = require("../../utils/sanitize");

const INTENSITIES = ["passive", "safe-active", "intrusive", "destructive"];
const PHASES = ["discovery", "checks"];
const SEVERITIES = ["critical", "high", "medium", "low", "info"];
const CONFIDENCES = ["confirmed", "firm", "tentative"];
const FINDING_TYPES = [
  "sqli",
  "xss",
  "headers",
  "https",
  "tls",
  "cookies",
  "exposed-endpoint",
  "input-reflection",
  "open-redirect",
  "network",
  "cve",
  "misconfiguration",
];

function intensityRank(level) {
  const rank = INTENSITIES.indexOf(level);
  if (rank === -1) throw new Error(`Unknown intensity ${level}`);
  return rank;
}

function intensityAllowed(checkIntensity, allowedIntensity) {
  return intensityRank(checkIntensity) <= intensityRank(allowedIntensity);
}

const checkSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  name: z.string().min(3),
  description: z.string().min(3),
  phase: z.enum(PHASES),
  intensity: z.enum(INTENSITIES),
  targetKinds: z.array(z.enum(["web", "network"])).min(1),
  cwe: z.string().regex(/^CWE-\d+$/).optional(),
  owasp: z.string().optional(),
  timeoutMs: z.number().int().positive().default(60_000),
  run: z.custom((value) => typeof value === "function", "run must be a function"),
  verify: z.custom((value) => typeof value === "function", "verify must be a function").optional(),
});

/** Validates a check definition at load time so a broken plugin fails fast. */
function defineCheck(definition) {
  const parsed = checkSchema.parse(definition);
  return Object.freeze({ ...parsed, run: definition.run, verify: definition.verify });
}

const findingInputSchema = z.object({
  type: z.enum(FINDING_TYPES),
  title: z.string().min(3).max(300),
  severity: z.enum(SEVERITIES),
  confidence: z.enum(CONFIDENCES).default("firm"),
  // Root-cause key: findings with the same check, host and key are one issue.
  key: z.string().min(1),
  endpoint: z.string().min(1),
  description: z.string().default(""),
  evidence: z.string().min(1),
  remediation: z.string().min(1),
  cwe: z.string().optional(),
  owasp: z.string().optional(),
  request: z.string().optional(),
  response: z.string().optional(),
  references: z.array(z.string()).default([]),
  replay: z.record(z.string(), z.unknown()).optional(),
});

/** Turns raw check output into the stored finding shape (masked, fingerprinted). */
function normalizeFinding(check, host, input) {
  const finding = findingInputSchema.parse(input);
  return {
    checkId: check.id,
    fingerprint: sha256(`${check.id}|${host}|${finding.key}`).slice(0, 32),
    type: finding.type,
    title: finding.title,
    severity: finding.severity,
    confidence: finding.confidence,
    cwe: finding.cwe || check.cwe || "",
    owasp: finding.owasp || check.owasp || "",
    description: finding.description,
    endpoint: maskSecrets(finding.endpoint),
    affected: [maskSecrets(finding.endpoint)],
    evidence: truncate(maskSecrets(finding.evidence), 1000),
    evidenceDetail: {
      request: finding.request ? truncate(maskSecrets(finding.request), 4000) : "",
      response: finding.response ? truncate(maskSecrets(finding.response), 4000) : "",
    },
    remediation: finding.remediation,
    references: finding.references,
    verified: finding.confidence === "confirmed",
    replay: finding.replay || null,
  };
}

const CONFIDENCE_RANK = { confirmed: 0, firm: 1, tentative: 2 };

/** One root cause across many URLs becomes one finding with an affected list. */
function groupFindings(findings) {
  const byFingerprint = new Map();
  for (const finding of findings) {
    const existing = byFingerprint.get(finding.fingerprint);
    if (!existing) {
      byFingerprint.set(finding.fingerprint, { ...finding, affected: [...finding.affected] });
      continue;
    }
    for (const endpoint of finding.affected) {
      if (!existing.affected.includes(endpoint)) existing.affected.push(endpoint);
    }
    if (CONFIDENCE_RANK[finding.confidence] < CONFIDENCE_RANK[existing.confidence]) {
      existing.confidence = finding.confidence;
      existing.verified = finding.verified;
    }
  }
  return [...byFingerprint.values()];
}

function formatExchange(response, { method = "GET", url } = {}) {
  if (!response) return { request: "", response: "" };
  const headerLines = Object.entries(response.headers || {})
    .map(([name, value]) => `${name}: ${Array.isArray(value) ? value.join(", ") : value}`)
    .join("\n");
  return {
    request: `${method} ${url || response.finalUrl || response.url}`,
    response: `HTTP ${response.status}\n${headerLines}\n\n${truncate(response.body || "", 1500)}`,
  };
}

module.exports = {
  INTENSITIES,
  SEVERITIES,
  CONFIDENCES,
  FINDING_TYPES,
  intensityRank,
  intensityAllowed,
  defineCheck,
  normalizeFinding,
  groupFindings,
  formatExchange,
};
