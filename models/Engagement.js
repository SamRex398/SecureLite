/**
 * An engagement is the authorisation record for client work (not a user
 * account): who the client is, exactly what may be tested, when, and how hard.
 * No scan can exist without one.
 */
const mongoose = require("mongoose");

const scopeEntrySchema = new mongoose.Schema(
  {
    kind: { type: String, enum: ["domain", "url_prefix", "cidr"], required: true },
    value: { type: String, required: true },
    raw: { type: String, required: true },
    includeSubdomains: { type: Boolean, default: false },
    origin: String,
    path: String,
    address: String,
    prefix: Number,
    family: { type: String, enum: ["ipv4", "ipv6"] },
  },
  { _id: false },
);

const engagementSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 200 },
    clientName: { type: String, required: true, trim: true, maxlength: 200 },
    clientContact: {
      name: { type: String, trim: true, maxlength: 200, default: "" },
      email: { type: String, trim: true, maxlength: 320, default: "" },
      phone: { type: String, trim: true, maxlength: 50, default: "" },
    },
    scope: {
      include: { type: [scopeEntrySchema], validate: (value) => value.length > 0 },
      exclude: { type: [scopeEntrySchema], default: [] },
    },
    testingWindow: {
      start: { type: Date, required: true },
      end: { type: Date, required: true },
      timezone: { type: String, default: "UTC" },
    },
    allowedIntensity: {
      type: String,
      enum: ["passive", "safe-active", "intrusive", "destructive"],
      default: "safe-active",
    },
    rateLimits: {
      requestsPerSecond: { type: Number, min: 1, max: 100, default: 5 },
      maxConcurrencyPerHost: { type: Number, min: 1, max: 20, default: 2 },
      maxRequestsPerScan: { type: Number, min: 10, max: 100_000, default: 5000 },
    },
    captureHarByDefault: { type: Boolean, default: false },
    authorization: {
      documentId: { type: mongoose.Schema.Types.ObjectId, default: null },
      fileName: { type: String, default: "" },
      sha256: { type: String, default: "" },
      sizeBytes: { type: Number, default: 0 },
      uploadedAt: { type: Date, default: null },
      signedBy: { type: String, trim: true, maxlength: 200, default: "" },
      reference: { type: String, trim: true, maxlength: 200, default: "" },
    },
    status: { type: String, enum: ["active", "closed"], default: "active", index: true },
    notes: { type: String, maxlength: 5000, default: "" },
    retentionDays: { type: Number, min: 1, max: 3650, default: 365 },
    createdBy: { type: String, default: "" },
  },
  { timestamps: true },
);

engagementSchema.index({ clientName: 1, createdAt: -1 });

engagementSchema.methods.isAuthorized = function isAuthorized() {
  return Boolean(this.authorization?.documentId);
};

module.exports = mongoose.models.Engagement || mongoose.model("Engagement", engagementSchema);
