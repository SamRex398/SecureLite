/**
 * Posture scoring (model "posture-v2"). The band comes from the most severe
 * open finding after confidence adjustment, so a pile of low-severity header
 * findings can never produce a High or Critical band. The 0–100 score is the
 * worst finding's weight plus a capped, diminishing contribution from the rest.
 * Integer arithmetic only.
 */
const MODEL = "posture-v2";
const ORDER = ["critical", "high", "medium", "low", "info"];
const WEIGHTS = { critical: 70, high: 45, medium: 20, low: 5, info: 0 };
const BANDS = { critical: "Critical", high: "High", medium: "Medium", low: "Low", info: "None" };
const MAX_ADDITIONAL_PENALTY = 25;

/** Tentative findings count one severity level lower: suspicion should not drive the headline. */
function effectiveSeverity(finding) {
  const index = ORDER.indexOf(finding.severity);
  if (finding.confidence === "tentative" && index < ORDER.length - 1) return ORDER[index + 1];
  return finding.severity;
}

function countBy(findings, field) {
  const counts = {};
  for (const finding of findings) counts[finding[field]] = (counts[finding[field]] || 0) + 1;
  return counts;
}

function calculateRiskScore(findings = []) {
  const open = findings.filter((finding) => (finding.triage || "open") === "open");
  const counts = { critical: 0, high: 0, medium: 0, low: 0, info: 0, ...countBy(open, "severity") };
  const confidenceCounts = { confirmed: 0, firm: 0, tentative: 0, ...countBy(open, "confidence") };

  const effective = open.map(effectiveSeverity).sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b));
  if (!effective.length || WEIGHTS[effective[0]] === 0) {
    return {
      model: MODEL,
      score: 100,
      riskBand: "None",
      counts,
      confidenceCounts,
      rationale: [open.length ? "Only informational findings are open." : "No open findings."],
    };
  }

  const [worst, ...rest] = effective;
  const additional = Math.min(
    MAX_ADDITIONAL_PENALTY,
    rest.reduce((sum, severity) => sum + Math.floor(WEIGHTS[severity] / 5), 0),
  );
  const score = Math.max(0, 100 - WEIGHTS[worst] - additional);
  const suppressed = findings.length - open.length;

  const rationale = [
    `Band set by the most severe open finding (effective severity: ${worst}).`,
    `Score = 100 − ${WEIGHTS[worst]} (worst finding) − ${additional} (other open findings, capped at ${MAX_ADDITIONAL_PENALTY}).`,
  ];
  if (confidenceCounts.tentative) {
    rationale.push(`${confidenceCounts.tentative} tentative finding(s) were weighted one severity level lower.`);
  }
  if (suppressed) rationale.push(`${suppressed} triaged finding(s) excluded (false positive, accepted risk or won't fix).`);

  return { model: MODEL, score, riskBand: BANDS[worst], counts, confidenceCounts, rationale };
}

module.exports = { calculateRiskScore, effectiveSeverity, SEVERITY_ORDER: ORDER };
