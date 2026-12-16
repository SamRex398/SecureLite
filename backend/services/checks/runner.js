/**
 * Executes checks phase by phase (discovery → checks → verification) with
 * per-check timeouts, intensity filtering, progress callbacks and resumability.
 * Aborts (cancel, kill switch, degraded target, closed window) stop the run;
 * every other check failure is recorded and the scan continues.
 */
const { intensityAllowed, normalizeFinding, groupFindings } = require("./framework");
const { withTimeout } = require("../../utils/timeout");
const { randomToken } = require("../../utils/helpers");
const {
  ScanAbortedError,
  TargetDegradedError,
  ScopeViolationError,
  CheckTimeoutError,
} = require("../../utils/errors");

const CHECK_CONCURRENCY = 3;
const VERIFY_TIMEOUT_MS = 30_000;

function isFatal(error) {
  return error instanceof ScanAbortedError || error instanceof TargetDegradedError;
}

function memo(factory) {
  let promise = null;
  return () => {
    if (!promise) promise = factory();
    return promise;
  };
}

/** Selects the checks a scan will run, with the reason any were left out. */
function planChecks(checks, { scanMode, allowedIntensity, onlyCheckIds = [] }) {
  const kinds = new Set(scanMode === "hybrid" ? ["web", "network"] : [scanMode]);
  const only = new Set(onlyCheckIds);
  const selected = [];
  const skipped = {};
  for (const check of checks) {
    if (!check.targetKinds.some((kind) => kinds.has(kind))) continue;
    if (only.size && check.phase !== "discovery" && !only.has(check.id)) continue;
    if (!intensityAllowed(check.intensity, allowedIntensity)) {
      skipped[check.id] = { status: "skipped", reason: `requires ${check.intensity} intensity` };
      continue;
    }
    selected.push(check);
  }
  return { selected, skipped };
}

async function runPool(items, limit, worker) {
  const queue = [...items];
  const runners = Array.from({ length: Math.min(limit, queue.length) }, async () => {
    while (queue.length) {
      await worker(queue.shift());
    }
  });
  await Promise.all(runners);
}

/**
 * @param {object} options
 * @param {object[]} options.checks
 * @param {{baseUrl?: string, host: string, scanMode: "web"|"network"|"hybrid"}} options.target
 * @param {string} options.allowedIntensity
 * @param {string[]} [options.onlyCheckIds] restrict a retest to these checks
 * @param {import('../http/guardedClient').GuardedHttpClient} options.http
 * @param {import('../net/guardedNet').GuardedNet} options.net
 * @param {{checkpoint: () => Promise<void>}} options.control
 * @param {object} options.log
 * @param {Set<string>} [options.completedCheckIds] checks-phase checks already finished by an earlier attempt
 * @param {object[]} [options.previousFindings] findings those checks produced
 * @param {(progress: object) => Promise<void>|void} [options.onProgress]
 * @param {(checkId: string, result: object, findings: object[]) => Promise<void>|void} [options.onCheckComplete]
 */
async function runChecks({
  checks,
  target,
  allowedIntensity,
  onlyCheckIds = [],
  http,
  net,
  control,
  log,
  completedCheckIds = new Set(),
  previousFindings = [],
  onProgress = () => {},
  onCheckComplete = () => {},
}) {
  const { selected, skipped } = planChecks(checks, { scanMode: target.scanMode, allowedIntensity, onlyCheckIds });
  const checkResults = { ...skipped };
  const findings = [...previousFindings];
  const output = {};
  const shared = new Map();
  const total = selected.length + 1; // +1 for the verification phase
  let completed = 0;

  const baseCtx = {
    target,
    http,
    net,
    shared,
    output,
    fetchBase: memo(() => http.request({ url: target.baseUrl, purpose: "baseline page" })),
    notFoundBaseline: memo(() =>
      http
        .request({ url: `${new URL(target.baseUrl).origin}/securelite-${randomToken(6)}`, maxRedirects: 0, purpose: "soft-404 baseline" })
        .catch(() => null),
    ),
  };

  const progress = (phase, currentCheck) =>
    onProgress({ phase, completed, total, percent: Math.floor((completed * 100) / total), currentCheck });

  async function execute(check) {
    if (completedCheckIds.has(check.id) && check.phase === "checks") {
      checkResults[check.id] = { status: "resumed" };
      completed += 1;
      return;
    }
    await control.checkpoint();
    await progress(check.phase, check.id);

    const produced = [];
    const ctx = Object.create(baseCtx);
    ctx.log = log.child({ checkId: check.id });
    ctx.report = (input) => produced.push(normalizeFinding(check, target.host, input));

    const startedAt = Date.now();
    let result;
    try {
      const returned = await withTimeout(Promise.resolve(check.run(ctx)), check.timeoutMs, `check ${check.id}`);
      const status = returned?.status === "not_applicable" ? "not_applicable" : produced.length ? "issues_found" : "passed";
      result = { status, findings: produced.length };
    } catch (error) {
      if (isFatal(error)) throw error;
      const status = error instanceof ScopeViolationError ? "blocked" : error instanceof CheckTimeoutError ? "timeout" : "error";
      result = { status, findings: produced.length, error: error.message };
      ctx.log.warn("check did not complete", { status, err: error });
    }
    result.durationMs = Date.now() - startedAt;
    checkResults[check.id] = result;
    findings.push(...produced);
    completed += 1;
    await onCheckComplete(check.id, result, produced);
  }

  // Discovery is sequential and always re-runs: later checks depend on its shared state.
  for (const check of selected.filter((entry) => entry.phase === "discovery")) {
    await execute(check);
  }
  await runPool(selected.filter((entry) => entry.phase === "checks"), CHECK_CONCURRENCY, execute);

  await progress("verification", null);
  const grouped = groupFindings(findings);
  await verifyFindings({ grouped, checks: selected, baseCtx, control, log });
  completed += 1;
  await progress("reporting", null);

  return { findings: grouped, checkResults, output };
}

async function verifyFindings({ grouped, checks, baseCtx, control, log }) {
  const byId = new Map(checks.map((check) => [check.id, check]));
  for (const finding of grouped) {
    const check = byId.get(finding.checkId);
    if (!check?.verify || finding.confidence === "confirmed") continue;
    await control.checkpoint();

    const ctx = Object.create(baseCtx);
    ctx.log = log.child({ checkId: check.id, phase: "verification" });
    try {
      const outcome = await withTimeout(Promise.resolve(check.verify(ctx, finding)), VERIFY_TIMEOUT_MS, `verify ${check.id}`);
      if (outcome === "confirmed") {
        finding.confidence = "confirmed";
        finding.verified = true;
      } else if (outcome === "not_reproduced") {
        finding.confidence = "tentative";
        finding.evidence = `${finding.evidence} [Verification replay did not reproduce this result.]`;
      }
    } catch (error) {
      if (isFatal(error)) throw error;
      ctx.log.warn("verification failed", { err: error });
    }
  }
}

module.exports = { runChecks, planChecks };
