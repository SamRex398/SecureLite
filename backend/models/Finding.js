/**
 * A finding is one root cause on one engagement, tracked across scans by its
 * fingerprint. Scans also embed a snapshot, but lifecycle (new / persisting /
 * fixed / regressed) and triage decisions live here so they carry forward.
 */
const mongoose = require("mongoose");

const findingSchema = new mongoose.Schema(
  {
    engagementId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    host: { type: String, required: true },
    fingerprint: { type: String, required: true },
    checkId: { type: String, required: true },
    type: { type: String, required: true },
    title: { type: String, required: true },
    severity: { type: String, enum: ["critical", "high", "medium", "low", "info"], required: true },
    confidence: { type: String, enum: ["confirmed", "firm", "tentative"], required: true },
    cwe: { type: String, default: "" },
    owasp: { type: String, default: "" },
    description: { type: String, default: "" },
    remediation: { type: String, default: "" },
    affected: { type: [String], default: [] },
    evidence: { type: String, default: "" },
    evidenceDetail: {
      request: { type: String, default: "" },
      response: { type: String, default: "" },
    },
    references: { type: [String], default: [] },
    lifecycle: {
      state: { type: String, enum: ["new", "persisting", "fixed", "regressed"], default: "new" },
      firstSeenAt: { type: Date, required: true },
      lastSeenAt: { type: Date, required: true },
      firstSeenScanId: { type: mongoose.Schema.Types.ObjectId, required: true },
      lastSeenScanId: { type: mongoose.Schema.Types.ObjectId, required: true },
      fixedAt: { type: Date, default: null },
      fixedInScanId: { type: mongoose.Schema.Types.ObjectId, default: null },
    },
    triage: {
      state: { type: String, enum: ["open", "false_positive", "accepted_risk", "wont_fix"], default: "open" },
      reason: { type: String, default: "" },
      owner: { type: String, default: "" },
      expiresAt: { type: Date, default: null },
      updatedAt: { type: Date, default: null },
      updatedBy: { type: String, default: "" },
    },
  },
  { timestamps: true },
);

findingSchema.index({ engagementId: 1, fingerprint: 1 }, { unique: true });
findingSchema.index({ engagementId: 1, host: 1, "lifecycle.state": 1 });

/** A suppression with a passed expiry date no longer suppresses. */
findingSchema.methods.effectiveTriageState = function effectiveTriageState(now = new Date()) {
  const { state, expiresAt } = this.triage || {};
  if (state && state !== "open" && expiresAt && expiresAt < now) return "open";
  return state || "open";
};

module.exports = mongoose.models.Finding || mongoose.model("Finding", findingSchema);
