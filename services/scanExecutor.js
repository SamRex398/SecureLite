/**
 * Runs one scan end to end inside a worker: re-checks policy, builds the
 * guarded network stack, runs the checks, reconciles findings, scores, and
 * stores the result. Abort reasons map to terminal statuses without retries.
 */
const fs = require("fs");
const path = require("path");
const Scan = require("../models/Scan");
const Engagement = require("../models/Engagement");
const Evidence = require("../models/Evidence");
const { env } = require("../config/env");
const { logger } = require("../utils/logger");
const { sha256 } = require("../utils/helpers");
const { ScanAbortedError, TargetDegradedError, ScopeViolationError, PolicyError } = require("../utils/errors");
const { assertScanAllowed, scopeGuardFor } = require("./scanPolicy");
const { HostThrottle } = require("./http/hostThrottle");
const { HarRecorder } = require("./http/harRecorder");
const { GuardedHttpClient } = require("./http/guardedClient");
const { GuardedNet } = require("./net/guardedNet");
const { ScanControl } = require("./scanControl");
const { runChecks } = require("./checks/runner");
const { listChecks } = require("./checks/registry");
const { reconcileFindings } = require("./findings/findingTracker");
const { calculateRiskScore } = require("./scoring/riskScoring");
const { buildRecommendations } = require("./recommendations/recommendationEngine");
const { recordAudit } = require("./audit/auditLog");

const PROGRESS_WRITE_INTERVAL_MS = 1000;

const DATA_SNAPSHOT = `cves.json@${sha256(fs.readFileSync(path.join(__dirname, "../data/cves.json"))).slice(0, 12)}`;

/** Thrown for failures a retry cannot fix; the worker converts it to a non-retryable job failure. */
class TerminalScanError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

function summarise(findings, scoring) {
  const open = findings.filter((finding) => finding.triage === "open");
  if (!open.length) return "Scan completed. No open findings.";
  const parts = ["critical", "high", "medium", "low", "info"]
    .filter((severity) => scoring.counts[severity])
    .map((severity) => `${scoring.counts[severity]} ${severity}`);
  return `Scan completed with ${open.length} open finding(s): ${parts.join(", ")}. Risk band: ${scoring.riskBand}.`;
}

function buildStack({ scan, engagement, control, hardBlocks }) {
  const scopeGuard = scopeGuardFor(engagement, hardBlocks ? { hardBlocks } : {});
  const throttle = new HostThrottle({
    requestsPerSecond: engagement.rateLimits.requestsPerSecond,
    maxConcurrencyPerHost: engagement.rateLimits.maxConcurrencyPerHost,
  });
  const recorder = new HarRecorder({ enabled: scan.captureHar });
  const http = new GuardedHttpClient({
    scopeGuard,
    throttle,
    recorder,
    control,
    userAgent: env.SCAN_USER_AGENT,
    maxRequests: engagement.rateLimits.maxRequestsPerScan,
  });
  const net = new GuardedNet({ scopeGuard, throttle, control });
  return { scopeGuard, http, net, recorder };
}

/**
 * @param {string} scanId
 * @param {{ onProgress?: (p: object) => Promise<void>, isFinalAttempt?: boolean,
 *   hardBlocks?: import('./scope/hardBlocks').HardBlockList }} [options] hardBlocks overrides the process-wide list (tests)
 */
async function executeScan(scanId, { onProgress = async () => {}, isFinalAttempt = true, hardBlocks } = {}) {
  const scan = await Scan.findById(scanId);
  if (!scan) throw new TerminalScanError(`Scan ${scanId} not found`, "failed");
  if (["done", "cancelled"].includes(scan.status)) return { status: scan.status };

  const log = logger.child({ scanId, engagementId: String(scan.engagementId) });
  const audit = (action, details = {}) =>
    recordAudit({ actor: "worker", action, engagementId: scan.engagementId, scanId: scan._id, details });

  if (scan.control.state === "cancel") {
    scan.status = "cancelled";
    await scan.save();
    await audit("scan.cancelled", { before: "start" });
    return { status: "cancelled" };
  }

  const engagement = await Engagement.findById(scan.engagementId);
  if (!engagement) throw new TerminalScanError("Engagement no longer exists", "failed");
  try {
    assertScanAllowed({ engagement, intensity: scan.intensity, confirmIntrusive: true });
    scopeGuardFor(engagement, hardBlocks ? { hardBlocks } : {}).checkUrl(scan.normalizedTarget);
  } catch (error) {
    if (error instanceof PolicyError || error instanceof ScopeViolationError) {
      throw new TerminalScanError(`Policy check failed at start: ${error.message}`, "failed");
    }
    throw error;
  }

  const control = new ScanControl({
    scanId,
    onStateChange: async (state) => {
      await Scan.updateOne({ _id: scanId }, { $set: { status: state } });
      await audit(state === "paused" ? "scan.paused" : "scan.resumed");
    },
  });
  const { http, net, recorder } = buildStack({ scan, engagement, control, hardBlocks });

  scan.status = "running";
  scan.attempts += 1;
  scan.report.startedAt = scan.report.startedAt || new Date();
  scan.report.errorMessage = "";
  await scan.save();
  await audit("scan.started", { attempt: scan.attempts, intensity: scan.intensity, scanMode: scan.scanMode, captureHar: scan.captureHar });

  let lastProgressWrite = 0;
  const target = { baseUrl: scan.normalizedTarget, host: scan.host, scanMode: scan.scanMode };

  try {
    const result = await runChecks({
      checks: listChecks(),
      target,
      allowedIntensity: scan.intensity,
      onlyCheckIds: scan.onlyCheckIds,
      http,
      net,
      control,
      log,
      completedCheckIds: new Set(scan.completedCheckIds),
      previousFindings: scan.partialFindings.map((finding) => finding.toObject()),
      onProgress: async (progress) => {
        await onProgress(progress);
        const now = Date.now();
        if (now - lastProgressWrite < PROGRESS_WRITE_INTERVAL_MS && progress.phase !== "reporting") return;
        lastProgressWrite = now;
        await Scan.updateOne({ _id: scanId }, { $set: { progress: { ...progress, updatedAt: new Date() }, requestCount: http.requestCount } });
      },
      onCheckComplete: async (checkId, checkResult, produced) => {
        const update = { $set: { [`checkResults.${checkId}`]: checkResult } };
        if (checkResult.status !== "error" && checkResult.status !== "timeout") {
          update.$addToSet = { completedCheckIds: checkId };
          update.$push = { partialFindings: { $each: produced } };
        }
        await Scan.updateOne({ _id: scanId }, update);
        await audit("check.completed", { checkId, status: checkResult.status, findings: checkResult.findings, durationMs: checkResult.durationMs });
      },
    });

    const { snapshot, fixedFingerprints } = await reconcileFindings({ scan, findings: result.findings, checkResults: result.checkResults });
    const scoring = calculateRiskScore(snapshot);
    const lifecycleCounts = { new: 0, persisting: 0, regressed: 0, fixed: fixedFingerprints.length };
    for (const finding of snapshot) lifecycleCounts[finding.lifecycle] += 1;

    let harEvidenceId = null;
    if (scan.captureHar) {
      const evidence = await Evidence.create({
        scanId: scan._id,
        engagementId: scan.engagementId,
        kind: "har",
        data: recorder.toHar(),
        entryCount: recorder.entries.length,
      });
      harEvidenceId = evidence._id;
    }

    const fresh = await Scan.findById(scanId);
    fresh.set({
      status: "done",
      findings: snapshot,
      fixedFingerprints,
      partialFindings: [],
      checkResults: result.checkResults,
      services: result.output.services || [],
      output: { ports: result.output.ports || [], legacyProtocols: result.output.legacyProtocols || [], tls: result.output.tls || null },
      recommendations: buildRecommendations(snapshot),
      score: scoring.score,
      summary: summarise(snapshot, scoring),
      requestCount: http.requestCount,
      harEvidenceId,
      progress: { phase: "done", completed: 1, total: 1, percent: 100, currentCheck: null, updatedAt: new Date() },
    });
    fresh.set("report", {
      ...fresh.report.toObject(),
      riskBand: scoring.riskBand,
      scoringModel: scoring.model,
      scoringRationale: scoring.rationale,
      totalFindings: snapshot.length,
      counts: scoring.counts,
      confidenceCounts: scoring.confidenceCounts,
      lifecycleCounts,
      completedAt: new Date(),
      dataSnapshot: DATA_SNAPSHOT,
    });
    await fresh.save();
    await audit("scan.completed", { findings: snapshot.length, riskBand: scoring.riskBand, score: scoring.score, requests: http.requestCount });
    return { status: "done" };
  } catch (error) {
    return handleFailure({ scanId, error, isFinalAttempt, audit, log, requestCount: http.requestCount });
  }
}

async function handleFailure({ scanId, error, isFinalAttempt, audit, log, requestCount }) {
  let status;
  let retryable = false;
  if (error instanceof ScanAbortedError) {
    status = /cancel|kill switch/.test(error.reason) ? "cancelled" : "failed";
  } else if (error instanceof TargetDegradedError) {
    status = "failed";
  } else {
    retryable = !isFinalAttempt;
    status = retryable ? "queued" : "failed";
  }

  await Scan.updateOne(
    { _id: scanId },
    {
      $set: {
        status,
        requestCount,
        "report.errorMessage": error.message,
        "report.completedAt": retryable ? null : new Date(),
        "progress.phase": status,
      },
    },
  );
  await audit(`scan.${status === "queued" ? "retrying" : status}`, { reason: error.message });
  log.warn("scan stopped", { status, err: error });

  if (retryable) throw error;
  return { status };
}

module.exports = { executeScan, TerminalScanError, DATA_SNAPSHOT };
