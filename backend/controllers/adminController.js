const mongoose = require("mongoose");
const AuditEvent = require("../models/AuditEvent");
const { getKillSwitch, setKillSwitch } = require("../services/scanControl");
const { verifyAuditChain, recordAudit } = require("../services/audit/auditLog");
const { triageFinding } = require("../services/triageService");
const { describeChecks } = require("../services/checks/registry");
const { verifyShareToken } = require("../services/reporting/shareLinks");
const { loadReport, sendReport } = require("./scanController");
const { getQueue } = require("../jobs/scanQueue");
const { withTimeout } = require("../utils/timeout");

exports.health = async (_req, res) => {
  const database = mongoose.connection.readyState === 1 ? "up" : "down";
  let queue = "down";
  try {
    const client = await withTimeout(getQueue().client, 1500, "queue connection");
    queue = (await withTimeout(client.ping(), 1500, "queue ping")) === "PONG" ? "up" : "down";
  } catch {
    queue = "down";
  }
  const ok = database === "up";
  res.status(ok ? 200 : 503).json({ success: ok, status: ok ? "ok" : "degraded", service: "SecureLite Scanner API v3.0", database, queue });
};

exports.listChecks = (_req, res) => {
  res.json({ success: true, data: describeChecks() });
};

exports.getKillSwitch = async (_req, res) => {
  res.json({ success: true, data: await getKillSwitch() });
};

exports.setKillSwitch = async (req, res) => {
  const { engaged, reason } = req.validated.body;
  const state = await setKillSwitch({ engaged, reason, actor: req.auth.keyId });
  await recordAudit({ actor: req.auth.keyId, action: engaged ? "control.kill_switch_engaged" : "control.kill_switch_released", details: { reason } });
  res.json({ success: true, data: state });
};

exports.listAudit = async (req, res) => {
  const { scanId, engagementId, limit } = req.validated.query;
  const filter = {};
  if (scanId) filter.scanId = scanId;
  if (engagementId) filter.engagementId = engagementId;
  const events = await AuditEvent.find(filter).sort({ seq: -1 }).limit(limit).lean();
  res.json({ success: true, count: events.length, data: events });
};

exports.verifyAudit = async (_req, res) => {
  res.json({ success: true, data: await verifyAuditChain() });
};

exports.triage = async (req, res) => {
  const finding = await triageFinding(req.validated.params.id, req.validated.body, req.auth.keyId);
  res.json({ success: true, data: finding });
};

/** Public route: serves exactly the report the signed token names, until it expires. */
exports.sharedReport = async (req, res) => {
  const { scanId, format } = verifyShareToken(req.validated.params.token);
  res.setHeader("X-Robots-Tag", "noindex, nofollow");
  res.setHeader("Referrer-Policy", "no-referrer");
  await sendReport(req, res, await loadReport(scanId), format, { audit: { via: "share-link" } });
};
