const Engagement = require("../models/Engagement");
const Finding = require("../models/Finding");
const engagements = require("../services/engagementService");

function present(engagement) {
  const json = engagement.toJSON();
  return {
    ...json,
    id: String(engagement._id),
    authorized: Boolean(engagement.authorization?.documentId),
    scope: {
      include: engagement.scope.include.map((entry) => entry.raw),
      exclude: engagement.scope.exclude.map((entry) => entry.raw),
    },
  };
}

exports.create = async (req, res) => {
  const engagement = await engagements.createEngagement(req.validated.body, req.auth.keyId);
  res.status(201).json({ success: true, data: present(engagement) });
};

exports.list = async (_req, res) => {
  const docs = await Engagement.find().sort({ createdAt: -1 }).limit(200);
  res.json({ success: true, data: docs.map(present) });
};

exports.get = async (req, res) => {
  const engagement = await engagements.findEngagement(req.validated.params.id);
  res.json({ success: true, data: present(engagement) });
};

exports.update = async (req, res) => {
  const engagement = await engagements.updateEngagement(req.validated.params.id, req.validated.body, req.auth.keyId);
  res.json({ success: true, data: present(engagement) });
};

exports.close = async (req, res) => {
  const engagement = await engagements.closeEngagement(req.validated.params.id, req.auth.keyId);
  res.json({ success: true, data: present(engagement) });
};

exports.uploadAuthorization = async (req, res) => {
  const engagement = await engagements.storeAuthorizationLetter(req.validated.params.id, req.body, {
    fileName: req.get("x-file-name"),
    actor: req.auth.keyId,
  });
  res.status(201).json({ success: true, data: present(engagement) });
};

exports.downloadAuthorization = async (req, res, next) => {
  const { stream, fileName } = await engagements.openAuthorizationLetter(req.validated.params.id, req.auth.keyId);
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `attachment; filename="${fileName.replace(/"/g, "")}"`);
  res.setHeader("Cache-Control", "no-store");
  stream.on("error", next);
  stream.pipe(res);
};

exports.listFindings = async (req, res) => {
  await engagements.findEngagement(req.validated.params.id);
  const { state, triage, severity, limit } = req.validated.query;
  const filter = { engagementId: req.validated.params.id };
  if (state) filter["lifecycle.state"] = state;
  if (triage) filter["triage.state"] = triage;
  if (severity) filter.severity = severity;
  const findings = await Finding.find(filter).sort({ updatedAt: -1 }).limit(limit);
  res.json({ success: true, count: findings.length, data: findings });
};
