/**
 * Operator control over running scans: a global kill switch (env or
 * database), and per-scan pause/resume/cancel. Workers call `checkpoint()`
 * before every request, so a stop takes effect within one poll interval.
 */
const Scan = require("../models/Scan");
const Setting = require("../models/Setting");
const { ScanAbortedError } = require("../utils/errors");
const { sleep } = require("../utils/timeout");
const { env } = require("../config/env");

const KILL_SWITCH_KEY = "killSwitch";

async function getKillSwitch() {
  if (env.KILL_SWITCH) return { engaged: true, source: "environment", reason: "KILL_SWITCH is set" };
  const setting = await Setting.findOne({ key: KILL_SWITCH_KEY }).lean();
  return { engaged: Boolean(setting?.value?.engaged), source: "database", reason: setting?.value?.reason || "" };
}

async function setKillSwitch({ engaged, reason = "", actor }) {
  await Setting.findOneAndUpdate(
    { key: KILL_SWITCH_KEY },
    { value: { engaged, reason, changedAt: new Date() }, updatedBy: actor },
    { upsert: true },
  );
  return getKillSwitch();
}

class ScanControl {
  constructor({ scanId, pollMs = 2000, onStateChange = async () => {}, now = Date.now, wait = sleep }) {
    this.scanId = scanId;
    this.pollMs = pollMs;
    this.onStateChange = onStateChange;
    this.now = now;
    this.wait = wait;
    this.cached = null;
    this.cachedAt = 0;
    this.refreshing = null;
    this.paused = false;
  }

  async refresh(force = false) {
    if (!force && this.cached && this.now() - this.cachedAt < this.pollMs) return this.cached;
    if (!this.refreshing) {
      this.refreshing = Promise.all([getKillSwitch(), Scan.findById(this.scanId).select("control").lean()])
        .then(([killSwitch, scan]) => {
          this.cached = { killSwitch, control: scan?.control?.state || "cancel" };
          this.cachedAt = this.now();
          return this.cached;
        })
        .finally(() => {
          this.refreshing = null;
        });
    }
    return this.refreshing;
  }

  static assertRunnable(state) {
    if (state.killSwitch.engaged) throw new ScanAbortedError("global kill switch engaged");
    if (state.control === "cancel") throw new ScanAbortedError("cancelled by operator");
  }

  async checkpoint() {
    let state = await this.refresh();
    ScanControl.assertRunnable(state);
    if (state.control !== "pause") return;

    if (!this.paused) {
      this.paused = true;
      await this.onStateChange("paused");
    }
    while (state.control === "pause") {
      await this.wait(this.pollMs);
      state = await this.refresh(true);
      ScanControl.assertRunnable(state);
    }
    if (this.paused) {
      this.paused = false;
      await this.onStateChange("running");
    }
  }
}

module.exports = { ScanControl, getKillSwitch, setKillSwitch };
