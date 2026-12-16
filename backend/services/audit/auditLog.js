/**
 * Writes and verifies the hash-chained audit trail. Details must never carry
 * personal data or secrets: pass ids, counts and outcomes only.
 */
const AuditEvent = require("../../models/AuditEvent");
const { sha256 } = require("../../utils/helpers");
const { logger } = require("../../utils/logger");

const GENESIS = "GENESIS";
const MAX_APPEND_ATTEMPTS = 8;

/** JSON with sorted keys so the same event always hashes the same way. */
function canonicalJson(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value ?? null);
  if (value instanceof Date) return JSON.stringify(value.toISOString());
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (typeof value.toHexString === "function") return JSON.stringify(value.toHexString());
  const keys = Object.keys(value).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(",")}}`;
}

function hashEvent(event) {
  return sha256(
    canonicalJson({
      seq: event.seq,
      at: new Date(event.at).toISOString(),
      actor: event.actor,
      action: event.action,
      engagementId: event.engagementId ? String(event.engagementId) : null,
      scanId: event.scanId ? String(event.scanId) : null,
      details: event.details || {},
      prevHash: event.prevHash,
    }),
  );
}

/**
 * Appends one event. Concurrent writers race on the unique `seq`; the loser
 * re-reads the chain head and retries, so the chain never forks.
 */
async function recordAudit({ actor, action, engagementId = null, scanId = null, details = {} }) {
  const plainDetails = JSON.parse(JSON.stringify(details));
  for (let attempt = 0; attempt < MAX_APPEND_ATTEMPTS; attempt += 1) {
    const head = await AuditEvent.findOne().sort({ seq: -1 }).select("seq hash").lean();
    const event = {
      seq: (head?.seq || 0) + 1,
      at: new Date(),
      actor: actor || "system",
      action,
      engagementId,
      scanId,
      details: plainDetails,
      prevHash: head?.hash || GENESIS,
    };
    event.hash = hashEvent(event);
    try {
      return await AuditEvent.create(event);
    } catch (error) {
      if (error?.code !== 11000) throw error;
    }
  }
  const error = new Error(`Could not append audit event ${action} after ${MAX_APPEND_ATTEMPTS} attempts`);
  logger.error("audit append failed", { action, err: error });
  throw error;
}

/** Walks the chain in order; returns the first broken sequence number if any. */
async function verifyAuditChain() {
  let prevHash = GENESIS;
  let expectedSeq = 1;
  let checked = 0;
  const cursor = AuditEvent.find().sort({ seq: 1 }).lean().cursor();
  for await (const event of cursor) {
    if (event.seq !== expectedSeq) return { valid: false, checked, brokenAt: expectedSeq, reason: "missing event" };
    if (event.prevHash !== prevHash || hashEvent(event) !== event.hash) {
      return { valid: false, checked, brokenAt: event.seq, reason: "hash mismatch" };
    }
    prevHash = event.hash;
    expectedSeq += 1;
    checked += 1;
  }
  return { valid: true, checked, brokenAt: null, reason: null };
}

module.exports = { recordAudit, verifyAuditChain, hashEvent, canonicalJson };
