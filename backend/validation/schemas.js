/**
 * Allow-list request schemas. Every object is .strict(): unknown fields are
 * rejected rather than silently dropped.
 */
const { z } = require("zod");
const { INTENSITIES } = require("../services/checks/framework");

const objectId = z.string().regex(/^[a-f0-9]{24}$/i, "must be a valid id");
const isoDate = z.coerce.date();
const scopeLines = z.array(z.string().trim().min(1).max(2048)).max(500);

const contactSchema = z
  .object({
    name: z.string().trim().max(200).default(""),
    email: z.union([z.string().trim().email().max(320), z.literal("")]).default(""),
    phone: z.string().trim().max(50).default(""),
  })
  .strict();

const rateLimitsSchema = z
  .object({
    requestsPerSecond: z.number().int().min(1).max(100),
    maxConcurrencyPerHost: z.number().int().min(1).max(20),
    maxRequestsPerScan: z.number().int().min(10).max(100_000),
  })
  .strict()
  .partial();

const windowSchema = z
  .object({ start: isoDate, end: isoDate, timezone: z.string().max(64).default("UTC") })
  .strict()
  .refine((window) => window.end > window.start, { message: "end must be after start" });

const engagementBase = {
  name: z.string().trim().min(2).max(200),
  clientName: z.string().trim().min(2).max(200),
  clientContact: contactSchema.optional(),
  scope: z.object({ include: scopeLines.min(1), exclude: scopeLines.default([]) }).strict(),
  testingWindow: windowSchema,
  allowedIntensity: z.enum(INTENSITIES).default("safe-active"),
  rateLimits: rateLimitsSchema.optional(),
  captureHarByDefault: z.boolean().default(false),
  notes: z.string().max(5000).default(""),
  retentionDays: z.number().int().min(1).max(3650).default(365),
  authorization: z.object({ signedBy: z.string().trim().max(200), reference: z.string().trim().max(200) }).strict().partial().optional(),
};

const createEngagementBody = z.object(engagementBase).strict();

const updateEngagementBody = z
  .object({
    name: engagementBase.name,
    clientName: engagementBase.clientName,
    clientContact: contactSchema,
    scope: engagementBase.scope,
    testingWindow: windowSchema,
    allowedIntensity: z.enum(INTENSITIES),
    rateLimits: rateLimitsSchema,
    captureHarByDefault: z.boolean(),
    notes: z.string().max(5000),
    retentionDays: z.number().int().min(1).max(3650),
    authorization: engagementBase.authorization.unwrap(),
  })
  .strict()
  .partial()
  .refine((body) => Object.keys(body).length > 0, { message: "nothing to update" });

const createScanBody = z
  .object({
    engagementId: objectId,
    target: z.string().trim().min(1).max(2048),
    intensity: z.enum(INTENSITIES).optional(),
    confirmIntrusive: z.boolean().default(false),
    captureHar: z.boolean().optional(),
    priority: z.number().int().min(1).max(10).default(5),
  })
  .strict();

const idParams = z.object({ id: objectId }).strict();

const historyQuery = z
  .object({
    limit: z.coerce.number().int().min(1).max(100).default(20),
    engagementId: objectId.optional(),
  })
  .strict();

const controlBody = z.object({ reason: z.string().trim().max(500).default("") }).strict();

const killSwitchBody = z.object({ engaged: z.boolean(), reason: z.string().trim().max(500).default("") }).strict();

const triageBody = z
  .object({
    state: z.enum(["open", "false_positive", "accepted_risk", "wont_fix"]),
    reason: z.string().trim().max(2000).default(""),
    owner: z.string().trim().max(200).default(""),
    expiresAt: isoDate.nullable().default(null),
  })
  .strict()
  .refine((body) => body.state === "open" || body.reason.length >= 3, { message: "a reason is required to suppress a finding", path: ["reason"] });

const findingsQuery = z
  .object({
    state: z.enum(["new", "persisting", "fixed", "regressed"]).optional(),
    triage: z.enum(["open", "false_positive", "accepted_risk", "wont_fix"]).optional(),
    severity: z.enum(["critical", "high", "medium", "low", "info"]).optional(),
    limit: z.coerce.number().int().min(1).max(500).default(200),
  })
  .strict();

const shareBody = z
  .object({ format: z.enum(["html", "pdf", "json"]), ttlMinutes: z.number().int().min(1).max(7 * 24 * 60).default(60 * 24) })
  .strict();

const pdfBody = z.object({ password: z.string().min(8).max(128) }).strict();

const auditQuery = z
  .object({
    scanId: objectId.optional(),
    engagementId: objectId.optional(),
    limit: z.coerce.number().int().min(1).max(500).default(100),
  })
  .strict();

const shareTokenParams = z.object({ token: z.string().min(20).max(1000) }).strict();

module.exports = {
  createEngagementBody,
  updateEngagementBody,
  createScanBody,
  idParams,
  historyQuery,
  controlBody,
  killSwitchBody,
  triageBody,
  findingsQuery,
  shareBody,
  pdfBody,
  auditQuery,
  shareTokenParams,
};
