/**
 * Rules that decide whether a scan may start. Applied when the API accepts a
 * scan and again when the worker picks it up (the engagement may have changed
 * or the window may have closed while it was queued).
 */
const { PolicyError } = require("../utils/errors");
const { intensityAllowed } = require("./checks/framework");
const { ScopeGuard } = require("./scope/scopeGuard");
const { env } = require("../config/env");

function assertScanAllowed({ engagement, intensity, confirmIntrusive = false, now = new Date() }) {
  if (engagement.status !== "active") throw new PolicyError("Engagement is closed", "engagement_closed");
  if (!engagement.authorization?.documentId) {
    throw new PolicyError("Upload the signed authorization letter before scanning", "authorization_missing");
  }
  const { start, end } = engagement.testingWindow;
  if (now < start) throw new PolicyError("The engagement testing window has not opened yet", "outside_window");
  if (now > end) throw new PolicyError("The engagement testing window has closed", "outside_window");
  if (!intensityAllowed(intensity, engagement.allowedIntensity)) {
    throw new PolicyError(`Intensity ${intensity} exceeds the engagement maximum (${engagement.allowedIntensity})`, "intensity_not_allowed");
  }
  if (intensity === "intrusive" && !confirmIntrusive) {
    throw new PolicyError("Intrusive scans require explicit confirmation (confirmIntrusive: true)", "confirmation_required");
  }
  if (intensity === "destructive" && !env.ALLOW_DESTRUCTIVE) {
    throw new PolicyError("Destructive testing is disabled on this deployment", "destructive_disabled");
  }
}

function scopeGuardFor(engagement, options = {}) {
  return new ScopeGuard({
    scope: {
      include: engagement.scope.include.map((entry) => entry.toObject?.() ?? entry),
      exclude: engagement.scope.exclude.map((entry) => entry.toObject?.() ?? entry),
    },
    testingWindow: engagement.testingWindow,
    ...options,
  });
}

module.exports = { assertScanAllowed, scopeGuardFor };
