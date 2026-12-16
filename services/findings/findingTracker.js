/**
 * Reconciles one scan's findings with the engagement's finding history:
 * marks each as new / persisting / regressed, marks missing ones as fixed
 * (only when the check that would find them actually ran), and returns the
 * scan snapshot with triage decisions carried forward.
 */
const Finding = require("../../models/Finding");

const RAN_STATUSES = new Set(["passed", "issues_found", "resumed"]);

async function reconcileFindings({ scan, findings, checkResults, now = new Date() }) {
  const fingerprints = findings.map((finding) => finding.fingerprint);
  const existing = await Finding.find({ engagementId: scan.engagementId, fingerprint: { $in: fingerprints } });
  const byFingerprint = new Map(existing.map((doc) => [doc.fingerprint, doc]));
  const snapshot = [];

  for (const finding of findings) {
    let doc = byFingerprint.get(finding.fingerprint);
    let lifecycle;
    const fields = {
      checkId: finding.checkId,
      type: finding.type,
      title: finding.title,
      severity: finding.severity,
      confidence: finding.confidence,
      cwe: finding.cwe,
      owasp: finding.owasp,
      description: finding.description,
      remediation: finding.remediation,
      affected: finding.affected,
      evidence: finding.evidence,
      evidenceDetail: finding.evidenceDetail,
      references: finding.references,
    };

    if (!doc) {
      lifecycle = "new";
      doc = new Finding({
        engagementId: scan.engagementId,
        host: scan.host,
        fingerprint: finding.fingerprint,
        ...fields,
        lifecycle: { state: "new", firstSeenAt: now, lastSeenAt: now, firstSeenScanId: scan._id, lastSeenScanId: scan._id },
      });
    } else {
      lifecycle = doc.lifecycle.state === "fixed" ? "regressed" : "persisting";
      doc.set(fields);
      doc.lifecycle.state = lifecycle;
      doc.lifecycle.lastSeenAt = now;
      doc.lifecycle.lastSeenScanId = scan._id;
      doc.lifecycle.fixedAt = null;
      doc.lifecycle.fixedInScanId = null;
    }
    await doc.save();

    snapshot.push({
      ...finding,
      findingId: doc._id,
      lifecycle,
      triage: doc.effectiveTriageState(now),
    });
  }

  const ranCheckIds = Object.entries(checkResults)
    .filter(([, result]) => RAN_STATUSES.has(result.status))
    .map(([checkId]) => checkId);

  const fixed = await Finding.find({
    engagementId: scan.engagementId,
    host: scan.host,
    checkId: { $in: ranCheckIds },
    fingerprint: { $nin: fingerprints },
    "lifecycle.state": { $ne: "fixed" },
  }).select("fingerprint");

  if (fixed.length) {
    await Finding.updateMany(
      { _id: { $in: fixed.map((doc) => doc._id) } },
      { $set: { "lifecycle.state": "fixed", "lifecycle.fixedAt": now, "lifecycle.fixedInScanId": scan._id } },
    );
  }

  return { snapshot, fixedFingerprints: fixed.map((doc) => doc.fingerprint) };
}

module.exports = { reconcileFindings };
