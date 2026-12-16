/**
 * Append-only, hash-chained audit trail. Each event stores the hash of the
 * previous one, so any edit or deletion breaks the chain and is detectable
 * by `verifyAuditChain`. Update and delete operations are refused at the model.
 */
const mongoose = require("mongoose");

const auditEventSchema = new mongoose.Schema(
  {
    seq: { type: Number, required: true, unique: true },
    at: { type: Date, required: true },
    actor: { type: String, required: true }, // API key id or "worker"/"system"; never a secret
    action: { type: String, required: true, index: true },
    engagementId: { type: mongoose.Schema.Types.ObjectId, default: null, index: true },
    scanId: { type: mongoose.Schema.Types.ObjectId, default: null, index: true },
    details: { type: mongoose.Schema.Types.Mixed, default: {} },
    prevHash: { type: String, required: true },
    hash: { type: String, required: true },
  },
  { versionKey: false },
);

function refuseMutation() {
  throw new Error("Audit events are immutable");
}

for (const operation of [
  "updateOne",
  "updateMany",
  "findOneAndUpdate",
  "findOneAndReplace",
  "replaceOne",
  "deleteOne",
  "deleteMany",
  "findOneAndDelete",
]) {
  auditEventSchema.pre(operation, refuseMutation);
}

auditEventSchema.pre("save", function refuseResave() {
  if (!this.isNew) throw new Error("Audit events are immutable");
});

module.exports = mongoose.models.AuditEvent || mongoose.model("AuditEvent", auditEventSchema);
