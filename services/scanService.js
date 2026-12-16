/**
 * Accepting, controlling and retesting scans. Policy and scope are enforced
 * here before anything is queued; the worker enforces them again at start.
 */
const Scan = require("../models/Scan");
const { parseTarget } = require("../utils/urlValidator");
const { NotFoundError, PolicyError, ConflictError } = require("../utils/errors");
const { findEngagement } = require("./engagementService");
const { assertScanAllowed, scopeGuardFor } = require("./scanPolicy");
const { addScanJob } = require("../jobs/scanQueue");
const { recordAudit } = require("./audit/auditLog");
const { getKillSwitch } = require("./scanControl");

const ACTIVE = ["queued", "running", "paused"];

async function findScan(id) {
  const scan = await Scan.findById(id);
  if (!scan) throw new NotFoundError("Scan");
  return scan;
}

async function enqueue(scan, actor) {
  try {
    await addScanJob({ scanId: String(scan._id), priority: scan.priority });
  } catch (error) {
    scan.status = "failed";
    scan.set("report.errorMessage", "Scan queue unavailable");
    await scan.save();
    await recordAudit({ actor, action: "scan.queue_failed", engagementId: scan.engagementId, scanId: scan._id });
    throw error;
  }
}

async function createScan(body, actor) {
  const killSwitch = await getKillSwitch();
  if (killSwitch.engaged) throw new PolicyError("The global kill switch is engaged; no scans can start", "kill_switch");

  const engagement = await findEngagement(body.engagementId);
  const intensity = body.intensity || engagement.allowedIntensity;
  assertScanAllowed({ engagement, intensity, confirmIntrusive: body.confirmIntrusive });

  const target = parseTarget(body.target);
  // Name-level scope check now (fast feedback); address-level checks happen on every connection.
  scopeGuardFor(engagement).checkUrl(target.normalizedTarget);
  if (target.targetType !== "url") scopeGuardFor(engagement).checkHost(target.host);

  const scan = await Scan.create({
    engagementId: engagement._id,
    target: body.target,
    normalizedTarget: target.normalizedTarget,
    targetType: target.targetType,
    host: target.host,
    scanMode: target.scanMode,
    intensity,
    priority: body.priority,
    captureHar: body.captureHar ?? engagement.captureHarByDefault,
    requestedBy: actor,
    status: "queued",
  });
  await recordAudit({
    actor,
    action: "scan.requested",
    engagementId: engagement._id,
    scanId: scan._id,
    details: { host: target.host, scanMode: target.scanMode, intensity, captureHar: scan.captureHar, confirmIntrusive: body.confirmIntrusive },
  });
  await enqueue(scan, actor);
  return scan;
}

async function setControl(id, desired, reason, actor) {
  const scan = await findScan(id);
  if (!ACTIVE.includes(scan.status)) throw new ConflictError(`Scan is ${scan.status}; it can no longer be ${desired === "run" ? "resumed" : `${desired}d`}`);
  if (desired === "run" && scan.control.state !== "pause") throw new ConflictError("Scan is not paused");

  scan.set("control", { state: desired, reason, updatedAt: new Date() });
  // A queued scan that is cancelled never reaches a worker checkpoint, so finish it here.
  if (desired === "cancel" && scan.status === "queued") scan.status = "cancelled";
  await scan.save();
  const action = { pause: "scan.pause_requested", run: "scan.resume_requested", cancel: "scan.cancel_requested" }[desired];
  await recordAudit({ actor, action, engagementId: scan.engagementId, scanId: scan._id, details: { reason } });
  return scan;
}

/** Re-runs only the checks that produced open findings, to verify fixes. */
async function retestScan(id, actor) {
  const original = await findScan(id);
  if (original.status !== "done") throw new ConflictError("Only completed scans can be retested");
  const checkIds = [...new Set(original.findings.filter((finding) => finding.triage === "open").map((finding) => finding.checkId))];
  if (!checkIds.length) throw new ConflictError("No open findings to retest");

  const engagement = await findEngagement(original.engagementId);
  assertScanAllowed({ engagement, intensity: original.intensity, confirmIntrusive: true });

  const scan = await Scan.create({
    engagementId: original.engagementId,
    target: original.target,
    normalizedTarget: original.normalizedTarget,
    targetType: original.targetType,
    host: original.host,
    scanMode: original.scanMode,
    intensity: original.intensity,
    priority: 3,
    captureHar: original.captureHar,
    requestedBy: actor,
    onlyCheckIds: checkIds,
    retestOf: original._id,
    status: "queued",
  });
  await recordAudit({ actor, action: "scan.retest_requested", engagementId: scan.engagementId, scanId: scan._id, details: { retestOf: String(original._id), checkIds } });
  await enqueue(scan, actor);
  return scan;
}

module.exports = { findScan, createScan, setControl, retestScan };
