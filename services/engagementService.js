/**
 * Engagement lifecycle: create/update with parsed scope, authorization-letter
 * storage (private GridFS bucket, PDF verified by content), and closing.
 */
const crypto = require("crypto");
const mongoose = require("mongoose");
const Engagement = require("../models/Engagement");
const { parseScopeEntries } = require("./scope/scopeEntries");
const { ValidationError, NotFoundError, PolicyError } = require("../utils/errors");
const { recordAudit } = require("./audit/auditLog");

const AUTH_BUCKET = "authorizations";
const MAX_LETTER_BYTES = 10 * 1024 * 1024;

function parseScope(scope) {
  const include = parseScopeEntries(scope.include);
  const exclude = parseScopeEntries(scope.exclude || []);
  const errors = [...include.errors, ...exclude.errors];
  if (errors.length) throw new ValidationError("Invalid scope entries", errors.map((message) => ({ path: "scope", message })));
  return { include: include.entries, exclude: exclude.entries };
}

async function findEngagement(id) {
  const engagement = await Engagement.findById(id);
  if (!engagement) throw new NotFoundError("Engagement");
  return engagement;
}

async function createEngagement(body, actor) {
  const engagement = await Engagement.create({ ...body, scope: parseScope(body.scope), createdBy: actor });
  await recordAudit({
    actor,
    action: "engagement.created",
    engagementId: engagement._id,
    details: { scopeInclude: body.scope.include.length, scopeExclude: (body.scope.exclude || []).length, allowedIntensity: engagement.allowedIntensity },
  });
  return engagement;
}

async function updateEngagement(id, body, actor) {
  const engagement = await findEngagement(id);
  if (engagement.status === "closed") throw new PolicyError("Closed engagements cannot be changed", "engagement_closed");

  const { scope, authorization, rateLimits, ...rest } = body;
  engagement.set(rest);
  if (scope) engagement.scope = parseScope(scope);
  if (rateLimits) engagement.set("rateLimits", { ...engagement.rateLimits.toObject(), ...rateLimits });
  if (authorization) engagement.set("authorization", { ...engagement.authorization.toObject(), ...authorization });
  await engagement.save();

  await recordAudit({ actor, action: "engagement.updated", engagementId: engagement._id, details: { fields: Object.keys(body) } });
  return engagement;
}

async function closeEngagement(id, actor) {
  const engagement = await findEngagement(id);
  engagement.status = "closed";
  await engagement.save();
  await recordAudit({ actor, action: "engagement.closed", engagementId: engagement._id });
  return engagement;
}

function bucket() {
  return new mongoose.mongo.GridFSBucket(mongoose.connection.db, { bucketName: AUTH_BUCKET });
}

/** Stores a signed authorization letter. The file must really be a PDF (checked by its bytes, not its name). */
async function storeAuthorizationLetter(id, buffer, { fileName, actor }) {
  const engagement = await findEngagement(id);
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) throw new ValidationError("Upload a PDF file as the request body");
  if (buffer.length > MAX_LETTER_BYTES) throw new ValidationError("Authorization letter exceeds 10 MB");
  if (buffer.subarray(0, 5).toString("latin1") !== "%PDF-") throw new ValidationError("Authorization letter must be a PDF document");

  const sha256 = crypto.createHash("sha256").update(buffer).digest("hex");
  const safeName = String(fileName || "authorization.pdf").replace(/[^\w.\- ]/g, "_").slice(0, 120);
  const documentId = await new Promise((resolve, reject) => {
    const upload = bucket().openUploadStream(`${engagement._id}-${Date.now()}.pdf`, {
      metadata: { engagementId: engagement._id, sha256, originalName: safeName },
    });
    upload.once("finish", () => resolve(upload.id));
    upload.once("error", reject);
    upload.end(buffer);
  });

  // Earlier versions are kept: the letter that authorised past scans remains part of the record.
  engagement.set("authorization", {
    ...engagement.authorization.toObject(),
    documentId,
    fileName: safeName,
    sha256,
    sizeBytes: buffer.length,
    uploadedAt: new Date(),
  });
  await engagement.save();
  await recordAudit({ actor, action: "engagement.authorization_uploaded", engagementId: engagement._id, details: { sha256, sizeBytes: buffer.length } });
  return engagement;
}

async function openAuthorizationLetter(id, actor) {
  const engagement = await findEngagement(id);
  if (!engagement.authorization?.documentId) throw new NotFoundError("Authorization letter");
  await recordAudit({ actor, action: "engagement.authorization_downloaded", engagementId: engagement._id });
  return { stream: bucket().openDownloadStream(engagement.authorization.documentId), fileName: engagement.authorization.fileName };
}

module.exports = {
  findEngagement,
  createEngagement,
  updateEngagement,
  closeEngagement,
  storeAuthorizationLetter,
  openAuthorizationLetter,
  MAX_LETTER_BYTES,
};
