/** Global runtime switches shared by the API and every worker (e.g. the kill switch). */
const mongoose = require("mongoose");

const settingSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true },
    value: { type: mongoose.Schema.Types.Mixed, required: true },
    updatedBy: { type: String, default: "" },
  },
  { timestamps: true },
);

module.exports = mongoose.models.Setting || mongoose.model("Setting", settingSchema);
