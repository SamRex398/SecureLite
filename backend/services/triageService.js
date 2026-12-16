/**
 * Triage decisions on findings. A decision is stored on the cross-scan
 * Finding (so it carries forward) and pushed into every scan snapshot that
 * contains it, whose score and summary are then recomputed.
 */
const Finding = require("../models/Finding");
const Scan = require("../models/Scan");
const { NotFoundError } = require("../utils/errors");
const { calculateRiskScore } = require("./scoring/riskScoring");
const { buildRecommendations } = require("./recommendations/recommendationEngine");
const { recordAudit } = require("./audit/auditLog");

async function rescoreScan(scan) {
  const scoring = calculateRiskScore(scan.findings);
  scan.score = scoring.score;
  scan.recommendations = buildRecommendations(scan.findings);
  scan.set("report.riskBand", scoring.riskBand);
  scan.set("report.scoringRationale", scoring.rationale);
  scan.set("report.counts", scoring.counts);
  scan.set("report.confidenceCounts", scoring.confidenceCounts);
  await scan.save();
}

async function triageFinding(findingId, { state, reason, owner, expiresAt }, actor) {
  const finding = await Finding.findById(findingId);
  if (!finding) throw new NotFoundError("Finding");

  const previous = finding.triage.state;
  finding.set("triage", { state, reason, owner, expiresAt, updatedAt: new Date(), updatedBy: actor });
  await finding.save();

  const scans = await Scan.find({ engagementId: finding.engagementId, "findings.fingerprint": finding.fingerprint, status: "done" });
  for (const scan of scans) {
    for (const snapshot of scan.findings) {
      if (snapshot.fingerprint === finding.fingerprint) snapshot.triage = state;
    }
    await rescoreScan(scan);
  }

  await recordAudit({
    actor,
    action: "finding.triaged",
    engagementId: finding.engagementId,
    details: { findingId: String(finding._id), from: previous, to: state, expiresAt, scansUpdated: scans.length },
  });
  return finding;
}

/** Re-applies triage at read time so expired suppressions stop hiding findings. */
async function refreshTriage(scan, now = new Date()) {
  const ids = scan.findings.map((finding) => finding.findingId).filter(Boolean);
  if (!ids.length) return scan;
  const docs = await Finding.find({ _id: { $in: ids } });
  const byId = new Map(docs.map((doc) => [String(doc._id), doc.effectiveTriageState(now)]));
  let changed = false;
  for (const finding of scan.findings) {
    const state = byId.get(String(finding.findingId));
    if (state && state !== finding.triage) {
      finding.triage = state;
      changed = true;
    }
  }
  if (changed && scan.status === "done") await rescoreScan(scan);
  return scan;
}

module.exports = { triageFinding, refreshTriage };
