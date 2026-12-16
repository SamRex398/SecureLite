/**
 * Builds the report model shared by every output format (JSON, HTML, PDF,
 * CSV), so all formats show the same findings, ordering and suppressions.
 */
const { SEVERITY_ORDER } = require("../scoring/riskScoring");
const { escapeCsvCell } = require("../../utils/sanitize");

function buildReportModel(scan, engagement) {
  const findings = [...(scan.findings || [])]
    .filter((finding) => finding.triage === "open")
    .sort((a, b) => SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity));

  return {
    id: String(scan._id),
    engagement: engagement
      ? {
          id: String(engagement._id),
          name: engagement.name,
          clientName: engagement.clientName,
          scope: {
            include: engagement.scope.include.map((entry) => entry.raw),
            exclude: engagement.scope.exclude.map((entry) => entry.raw),
          },
          testingWindow: engagement.testingWindow,
        }
      : null,
    target: scan.target,
    normalizedTarget: scan.normalizedTarget,
    host: scan.host,
    scanMode: scan.scanMode,
    intensity: scan.intensity,
    status: scan.status,
    score: scan.score,
    riskBand: scan.report?.riskBand || "None",
    scoringModel: scan.report?.scoringModel || "",
    scoringRationale: scan.report?.scoringRationale || [],
    summary: scan.summary,
    counts: scan.report?.counts || {},
    confidenceCounts: scan.report?.confidenceCounts || {},
    lifecycleCounts: scan.report?.lifecycleCounts || {},
    suppressedCount: (scan.findings || []).length - findings.length,
    timestamps: {
      createdAt: scan.createdAt,
      startedAt: scan.report?.startedAt || null,
      completedAt: scan.report?.completedAt || null,
    },
    dataSnapshot: scan.report?.dataSnapshot || "",
    checkResults: scan.checkResults || {},
    services: scan.services || [],
    findings: findings.map((finding) => ({
      title: finding.title,
      severity: finding.severity,
      confidence: finding.confidence,
      verified: finding.verified,
      lifecycle: finding.lifecycle,
      type: finding.type,
      checkId: finding.checkId,
      cwe: finding.cwe,
      owasp: finding.owasp,
      description: finding.description,
      endpoint: finding.endpoint,
      affected: finding.affected,
      evidence: finding.evidence,
      evidenceDetail: finding.evidenceDetail,
      remediation: finding.remediation,
      references: finding.references,
      fingerprint: finding.fingerprint,
    })),
    recommendations: scan.recommendations || [],
    generatedAt: new Date().toISOString(),
  };
}

const CSV_COLUMNS = ["severity", "confidence", "lifecycle", "title", "cwe", "owasp", "endpoint", "affected", "evidence", "remediation", "fingerprint"];

function buildCsv(model) {
  const rows = [CSV_COLUMNS.join(",")];
  for (const finding of model.findings) {
    rows.push(
      CSV_COLUMNS.map((column) => escapeCsvCell(Array.isArray(finding[column]) ? finding[column].join(" ") : finding[column])).join(","),
    );
  }
  return `${rows.join("\r\n")}\r\n`;
}

module.exports = { buildReportModel, buildCsv };
