const mongoose = require("mongoose");

/** Snapshot of a finding as it stood in this scan (the cross-scan record is the Finding model). */
const scanFindingSchema = new mongoose.Schema(
  {
    findingId: { type: mongoose.Schema.Types.ObjectId, default: null },
    checkId: { type: String, required: true },
    fingerprint: { type: String, required: true },
    type: { type: String, required: true },
    severity: { type: String, enum: ["critical", "high", "medium", "low", "info"], required: true },
    confidence: { type: String, enum: ["confirmed", "firm", "tentative"], required: true },
    title: { type: String, required: true, trim: true },
    cwe: { type: String, default: "" },
    owasp: { type: String, default: "" },
    description: { type: String, default: "" },
    evidence: { type: String, required: true },
    evidenceDetail: {
      request: { type: String, default: "" },
      response: { type: String, default: "" },
    },
    endpoint: { type: String, required: true, trim: true },
    affected: { type: [String], default: [] },
    remediation: { type: String, required: true },
    references: { type: [String], default: [] },
    verified: { type: Boolean, default: false },
    lifecycle: { type: String, enum: ["new", "persisting", "regressed"], default: "new" },
    triage: { type: String, enum: ["open", "false_positive", "accepted_risk", "wont_fix"], default: "open" },
    replay: { type: mongoose.Schema.Types.Mixed, default: null },
  },
  { _id: false },
);

const tlsSchema = new mongoose.Schema(
  {
    present: { type: Boolean, default: false },
    subject: { type: String, default: "" },
    issuer: { type: String, default: "" },
    subjectAltNames: { type: [String], default: [] },
    validFrom: { type: Date, default: null },
    validTo: { type: Date, default: null },
    daysRemaining: { type: Number, default: null },
    selfSigned: { type: Boolean, default: false },
    trusted: { type: Boolean, default: false },
    trustError: { type: String, default: "" },
    hostnameMatches: { type: Boolean, default: false },
    protocol: { type: String, default: "" },
    cipher: { type: String, default: "" },
    keyBits: { type: Number, default: null },
    keyType: { type: String, default: "" },
  },
  { _id: false },
);

const serviceSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    port: { type: Number, required: true },
    protocol: { type: String, default: "tcp" },
    state: { type: String, enum: ["open", "closed", "filtered", "unknown"], default: "unknown" },
    product: { type: String, default: "" },
    version: { type: String, default: "" },
    banner: { type: String, default: "" },
    server: { type: String, default: "" },
    tls: { type: tlsSchema, default: () => ({}) },
  },
  { _id: false },
);

const SEVERITY_COUNTS = {
  critical: { type: Number, default: 0 },
  high: { type: Number, default: 0 },
  medium: { type: Number, default: 0 },
  low: { type: Number, default: 0 },
  info: { type: Number, default: 0 },
};

const scanSchema = new mongoose.Schema(
  {
    engagementId: { type: mongoose.Schema.Types.ObjectId, ref: "Engagement", index: true },
    target: { type: String, required: true, trim: true },
    normalizedTarget: { type: String, required: true, trim: true },
    targetType: { type: String, enum: ["url", "hostname", "ip"], required: true },
    host: { type: String, required: true, trim: true, lowercase: true },
    scanMode: { type: String, enum: ["web", "network", "hybrid"], required: true, default: "web" },
    intensity: { type: String, enum: ["passive", "safe-active", "intrusive", "destructive"], default: "safe-active" },
    priority: { type: Number, min: 1, max: 10, default: 5 },
    captureHar: { type: Boolean, default: false },
    requestedBy: { type: String, default: "" },
    // Retest scans run only these checks (plus the discovery they depend on).
    onlyCheckIds: { type: [String], default: [] },
    retestOf: { type: mongoose.Schema.Types.ObjectId, default: null },

    status: {
      type: String,
      enum: ["queued", "running", "paused", "done", "failed", "cancelled"],
      default: "queued",
      index: true,
    },
    // Desired state written by the API; the worker obeys it at the next checkpoint.
    control: {
      state: { type: String, enum: ["run", "pause", "cancel"], default: "run" },
      reason: { type: String, default: "" },
      updatedAt: { type: Date, default: null },
    },
    progress: {
      phase: { type: String, default: "queued" },
      completed: { type: Number, default: 0 },
      total: { type: Number, default: 0 },
      percent: { type: Number, default: 0 },
      currentCheck: { type: String, default: null },
      updatedAt: { type: Date, default: null },
    },
    attempts: { type: Number, default: 0 },
    completedCheckIds: { type: [String], default: [] },
    partialFindings: { type: [scanFindingSchema], default: [] },
    checkResults: { type: mongoose.Schema.Types.Mixed, default: {} },
    output: {
      ports: { type: [mongoose.Schema.Types.Mixed], default: [] },
      legacyProtocols: { type: [String], default: [] },
      tls: { type: tlsSchema, default: null },
    },
    requestCount: { type: Number, default: 0 },
    harEvidenceId: { type: mongoose.Schema.Types.ObjectId, default: null },

    services: { type: [serviceSchema], default: [] },
    findings: { type: [scanFindingSchema], default: [] },
    fixedFingerprints: { type: [String], default: [] },
    recommendations: { type: [String], default: [] },
    score: { type: Number, min: 0, max: 100, default: 0 },
    summary: { type: String, default: "" },
    report: {
      riskBand: { type: String, enum: ["None", "Low", "Medium", "High", "Critical"], default: "None" },
      scoringModel: { type: String, default: "" },
      scoringRationale: { type: [String], default: [] },
      totalFindings: { type: Number, default: 0 },
      counts: SEVERITY_COUNTS,
      confidenceCounts: {
        confirmed: { type: Number, default: 0 },
        firm: { type: Number, default: 0 },
        tentative: { type: Number, default: 0 },
      },
      lifecycleCounts: {
        new: { type: Number, default: 0 },
        persisting: { type: Number, default: 0 },
        regressed: { type: Number, default: 0 },
        fixed: { type: Number, default: 0 },
      },
      errorMessage: { type: String, default: "" },
      startedAt: { type: Date, default: null },
      completedAt: { type: Date, default: null },
      dataSnapshot: { type: String, default: "" },
    },
  },
  { timestamps: true },
);

scanSchema.index({ createdAt: -1 });
scanSchema.index({ engagementId: 1, host: 1, createdAt: -1 });

/** Findings shown to clients: suppressed (triaged) findings are excluded. */
scanSchema.virtual("vulnerabilities").get(function vulnerabilities() {
  return (this.findings || []).filter((finding) => finding.triage === "open");
});

scanSchema.set("toJSON", { virtuals: true, versionKey: false });

module.exports = mongoose.models.Scan || mongoose.model("Scan", scanSchema);
