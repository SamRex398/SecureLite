/** Bulky per-scan evidence (HAR captures) kept out of the scan document. Already masked when stored. */
const mongoose = require("mongoose");

const evidenceSchema = new mongoose.Schema(
  {
    scanId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    engagementId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    kind: { type: String, enum: ["har"], required: true },
    data: { type: mongoose.Schema.Types.Mixed, required: true },
    entryCount: { type: Number, default: 0 },
  },
  { timestamps: true },
);

module.exports = mongoose.models.Evidence || mongoose.model("Evidence", evidenceSchema);
