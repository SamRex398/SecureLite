const Scan = require("../models/Scan");
const Engagement = require("../models/Engagement");
const Evidence = require("../models/Evidence");
const scans = require("../services/scanService");
const { refreshTriage } = require("../services/triageService");
const { buildReportModel, buildCsv } = require("../services/reporting/reportBuilder");
const { buildHtmlReport, HTML_REPORT_HEADERS } = require("../services/reporting/htmlReportBuilder");
const { buildPdfReport } = require("../services/reporting/pdfReportBuilder");
const { createShareToken } = require("../services/reporting/shareLinks");
const { recordAudit } = require("../services/audit/auditLog");
const { ConflictError, NotFoundError } = require("../utils/errors");

const TERMINAL = new Set(["done", "failed", "cancelled"]);
const SSE_POLL_MS = 1000;
const SSE_HEARTBEAT_MS = 15_000;

function presentScan(scan) {
  return { ...scan.toJSON(), id: String(scan._id) };
}

async function loadReport(id) {
  const scan = await scans.findScan(id);
  if (scan.status !== "done") throw new ConflictError(`Report unavailable: scan is ${scan.status}`);
  await refreshTriage(scan);
  const engagement = scan.engagementId ? await Engagement.findById(scan.engagementId) : null;
  return { scan, model: buildReportModel(scan, engagement) };
}

function auditExport(req, scan, format, extra = {}) {
  return recordAudit({
    actor: req.auth?.keyId || "share-link",
    action: "report.exported",
    engagementId: scan.engagementId,
    scanId: scan._id,
    details: { format, ...extra },
  });
}

/** Sends a report in the requested format. Shared by the API and share-link routes. */
async function sendReport(req, res, { scan, model }, format, options = {}) {
  await auditExport(req, scan, format, options.audit);
  const base = `securelite-${scan.host.replace(/[^\w.-]/g, "_")}-${String(scan._id).slice(-6)}`;
  res.setHeader("Cache-Control", "no-store");
  switch (format) {
    case "json":
      return res.json({ success: true, data: model });
    case "html":
      res.set(HTML_REPORT_HEADERS);
      return res.send(buildHtmlReport(model));
    case "csv":
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="${base}.csv"`);
      return res.send(buildCsv(model));
    case "pdf": {
      const pdf = await buildPdfReport(model, { password: options.password });
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Disposition", `attachment; filename="${base}.pdf"`);
      return res.send(pdf);
    }
    default:
      throw new NotFoundError("Report format");
  }
}

exports.sendReport = sendReport;
exports.loadReport = loadReport;

exports.createScan = async (req, res) => {
  const scan = await scans.createScan(req.validated.body, req.auth.keyId);
  res.status(202).json({
    success: true,
    message: "Scan queued",
    data: { id: String(scan._id), _id: String(scan._id), status: scan.status, target: scan.target, host: scan.host, scanMode: scan.scanMode, intensity: scan.intensity },
  });
};

exports.getScanHistory = async (req, res) => {
  const { limit, engagementId } = req.validated.query;
  const filter = engagementId ? { engagementId } : {};
  const docs = await Scan.find(filter)
    .sort({ createdAt: -1 })
    .limit(limit)
    .select("_id engagementId target normalizedTarget targetType host scanMode intensity status score report.riskBand progress createdAt retestOf");
  res.json({ success: true, count: docs.length, data: docs.map(presentScan) });
};

exports.getScanById = async (req, res) => {
  const scan = await scans.findScan(req.validated.params.id);
  if (scan.status === "done") await refreshTriage(scan);
  const data = presentScan(scan);
  delete data.partialFindings;
  res.json({ success: true, data });
};

/** Server-sent events with live phase progress until the scan reaches a terminal state. */
exports.streamScanEvents = async (req, res) => {
  const id = req.validated.params.id;
  await scans.findScan(id);

  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-store",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });

  let lastPayload = "";
  let lastWrite = Date.now();
  let closed = false;
  req.on("close", () => {
    closed = true;
  });

  while (!closed) {
    const scan = await Scan.findById(id).select("status progress control report.riskBand report.errorMessage score requestCount").lean();
    if (!scan) break;
    const payload = JSON.stringify({
      status: scan.status,
      progress: scan.progress,
      control: scan.control?.state,
      requestCount: scan.requestCount,
      riskBand: scan.report?.riskBand,
      score: scan.score,
      errorMessage: scan.report?.errorMessage || "",
    });
    if (payload !== lastPayload) {
      res.write(`event: progress\ndata: ${payload}\n\n`);
      lastPayload = payload;
      lastWrite = Date.now();
    } else if (Date.now() - lastWrite > SSE_HEARTBEAT_MS) {
      res.write(": keep-alive\n\n");
      lastWrite = Date.now();
    }
    if (TERMINAL.has(scan.status)) {
      res.write(`event: end\ndata: ${JSON.stringify({ status: scan.status })}\n\n`);
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, SSE_POLL_MS));
  }
  res.end();
};

exports.pauseScan = async (req, res) => {
  const scan = await scans.setControl(req.validated.params.id, "pause", req.validated.body.reason, req.auth.keyId);
  res.json({ success: true, data: { id: String(scan._id), status: scan.status, control: scan.control.state } });
};

exports.resumeScan = async (req, res) => {
  const scan = await scans.setControl(req.validated.params.id, "run", req.validated.body.reason, req.auth.keyId);
  res.json({ success: true, data: { id: String(scan._id), status: scan.status, control: scan.control.state } });
};

exports.cancelScan = async (req, res) => {
  const scan = await scans.setControl(req.validated.params.id, "cancel", req.validated.body.reason, req.auth.keyId);
  res.json({ success: true, data: { id: String(scan._id), status: scan.status, control: scan.control.state } });
};

exports.retestScan = async (req, res) => {
  const scan = await scans.retestScan(req.validated.params.id, req.auth.keyId);
  res.status(202).json({ success: true, data: { id: String(scan._id), status: scan.status, onlyCheckIds: scan.onlyCheckIds } });
};

exports.reportJson = async (req, res) => sendReport(req, res, await loadReport(req.validated.params.id), "json");
exports.reportHtml = async (req, res) => sendReport(req, res, await loadReport(req.validated.params.id), "html");
exports.reportCsv = async (req, res) => sendReport(req, res, await loadReport(req.validated.params.id), "csv");
exports.reportPdf = async (req, res) => sendReport(req, res, await loadReport(req.validated.params.id), "pdf");

/** Password-protected PDF: the password travels in the body, never in a URL. */
exports.reportPdfProtected = async (req, res) =>
  sendReport(req, res, await loadReport(req.validated.params.id), "pdf", { password: req.validated.body.password, audit: { passwordProtected: true } });

exports.createShareLink = async (req, res) => {
  const scan = await scans.findScan(req.validated.params.id);
  if (scan.status !== "done") throw new ConflictError("Only completed scans can be shared");
  const { format, ttlMinutes } = req.validated.body;
  const { token, expiresAt } = createShareToken({ scanId: scan._id, format, ttlMinutes });
  await recordAudit({ actor: req.auth.keyId, action: "report.share_link_created", engagementId: scan.engagementId, scanId: scan._id, details: { format, expiresAt } });
  res.status(201).json({ success: true, data: { path: `/shared/${token}`, expiresAt, format } });
};

exports.downloadHar = async (req, res) => {
  const scan = await scans.findScan(req.validated.params.id);
  if (!scan.harEvidenceId) throw new NotFoundError("HAR capture");
  const evidence = await Evidence.findById(scan.harEvidenceId).lean();
  if (!evidence) throw new NotFoundError("HAR capture");
  await auditExport(req, scan, "har");
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Content-Disposition", `attachment; filename="scan-${scan._id}.har"`);
  res.setHeader("Cache-Control", "no-store");
  res.send(JSON.stringify(evidence.data));
};
