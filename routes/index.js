/**
 * Route table. Everything except /health and /shared/:token requires the API
 * key (and IP allowlist when configured); every input is schema-validated.
 */
const express = require("express");
const { validate } = require("../middlewares/validationMiddleware");
const { rateLimit } = require("../middlewares/rateLimiteMiddleware");
const schemas = require("../validation/schemas");
const engagement = require("../controllers/engagementController");
const scan = require("../controllers/scanController");
const admin = require("../controllers/adminController");
const { MAX_LETTER_BYTES } = require("../services/engagementService");

function publicRoutes() {
  const router = express.Router();
  router.get("/health", admin.health);
  router.get(
    "/shared/:token",
    rateLimit({ windowMs: 60_000, max: 30, keyPrefix: "shared" }),
    validate({ params: schemas.shareTokenParams }),
    admin.sharedReport,
  );
  return router;
}

function protectedRoutes() {
  const router = express.Router();
  const id = validate({ params: schemas.idParams });
  const scanCreationLimit = rateLimit({ windowMs: 60_000, max: 20, keyPrefix: "scan-create" });

  router.get("/checks", admin.listChecks);

  router.post("/engagements", validate({ body: schemas.createEngagementBody }), engagement.create);
  router.get("/engagements", engagement.list);
  router.get("/engagements/:id", id, engagement.get);
  router.patch("/engagements/:id", validate({ params: schemas.idParams, body: schemas.updateEngagementBody }), engagement.update);
  router.post("/engagements/:id/close", id, engagement.close);
  router.post(
    "/engagements/:id/authorization",
    express.raw({ type: "application/pdf", limit: MAX_LETTER_BYTES }),
    id,
    engagement.uploadAuthorization,
  );
  router.get("/engagements/:id/authorization", id, engagement.downloadAuthorization);
  router.get("/engagements/:id/findings", validate({ params: schemas.idParams, query: schemas.findingsQuery }), engagement.listFindings);

  router.post("/scan", scanCreationLimit, validate({ body: schemas.createScanBody }), scan.createScan);
  router.get("/scan/history", validate({ query: schemas.historyQuery }), scan.getScanHistory);
  router.get("/scan/:id", id, scan.getScanById);
  router.get("/scan/:id/events", id, scan.streamScanEvents);
  router.post("/scan/:id/pause", validate({ params: schemas.idParams, body: schemas.controlBody }), scan.pauseScan);
  router.post("/scan/:id/resume", validate({ params: schemas.idParams, body: schemas.controlBody }), scan.resumeScan);
  router.post("/scan/:id/cancel", validate({ params: schemas.idParams, body: schemas.controlBody }), scan.cancelScan);
  router.post("/scan/:id/retest", scanCreationLimit, id, scan.retestScan);
  router.get("/scan/:id/report.json", id, scan.reportJson);
  router.get("/scan/:id/report.html", id, scan.reportHtml);
  router.get("/scan/:id/report.csv", id, scan.reportCsv);
  router.get("/scan/:id/report.pdf", id, scan.reportPdf);
  router.post("/scan/:id/report.pdf", validate({ params: schemas.idParams, body: schemas.pdfBody }), scan.reportPdfProtected);
  router.post("/scan/:id/share", validate({ params: schemas.idParams, body: schemas.shareBody }), scan.createShareLink);
  router.get("/scan/:id/har", id, scan.downloadHar);

  router.patch("/findings/:id/triage", validate({ params: schemas.idParams, body: schemas.triageBody }), admin.triage);

  router.get("/control/kill-switch", admin.getKillSwitch);
  router.post("/control/kill-switch", validate({ body: schemas.killSwitchBody }), admin.setKillSwitch);
  router.get("/audit", validate({ query: schemas.auditQuery }), admin.listAudit);
  router.get("/audit/verify", admin.verifyAudit);

  return router;
}

module.exports = { publicRoutes, protectedRoutes };
