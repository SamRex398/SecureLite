/**
 * Parsed, validated process configuration. Every other module reads config from
 * here so a bad or missing variable fails at boot instead of mid-scan.
 */
require("dotenv").config({ quiet: true });
const { z } = require("zod");

const booleanFlag = z
  .enum(["true", "false", "1", "0", ""])
  .optional()
  .transform((value) => value === "true" || value === "1");

const csv = z
  .string()
  .optional()
  .transform((value) =>
    (value || "")
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean),
  );

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  HOST: z.string().default("127.0.0.1"),
  PORT: z.coerce.number().int().min(1).max(65535).default(5000),
  // Db_Url is the legacy name kept so existing deployments keep working.
  MONGO_URL: z.string().optional(),
  Db_Url: z.string().optional(),
  REDIS_HOST: z.string().default("127.0.0.1"),
  REDIS_PORT: z.coerce.number().int().default(6379),
  REDIS_PASSWORD: z.string().optional(),
  CORS_ORIGINS: csv,
  // Format: "keyId:secret,keyId2:secret2". The id (never the secret) is what the audit log records.
  API_KEYS: csv,
  AUTH_DISABLED: booleanFlag,
  API_IP_ALLOWLIST: csv,
  TRUST_PROXY: z.string().optional(),
  // Extra hosts the scanner must never touch (SecureLite's own API, admin hosts, etc).
  INFRA_BLOCKED_HOSTS: csv,
  // The scanner's own networks (VPC, Docker bridge, e.g. 172.17.0.0/16), blocked like infrastructure.
  INFRA_BLOCKED_CIDRS: csv,
  SHARE_LINK_SECRET: z.string().min(32).optional(),
  ALLOW_DESTRUCTIVE: booleanFlag,
  KILL_SWITCH: booleanFlag,
  WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(50).default(3),
  SCAN_USER_AGENT: z.string().default("SecureLite-Scanner/3.0 (+authorized security testing)"),
  LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
});

const LOOPBACK_HOSTS = ["127.0.0.1", "localhost", "::1"];

function loadEnv(source = process.env) {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`);
    throw new Error(`Invalid environment configuration: ${issues.join("; ")}`);
  }

  const env = parsed.data;
  const mongoUrl = env.MONGO_URL || env.Db_Url;
  if (!mongoUrl && env.NODE_ENV !== "test") {
    throw new Error("Invalid environment configuration: MONGO_URL (or Db_Url) is required");
  }

  const bindsLoopback = LOOPBACK_HOSTS.includes(env.HOST);
  if (env.AUTH_DISABLED && !bindsLoopback) {
    throw new Error("AUTH_DISABLED is only allowed when HOST binds to loopback");
  }

  if (!env.AUTH_DISABLED && env.API_KEYS.length === 0 && env.NODE_ENV !== "test") {
    throw new Error("API_KEYS is required (or set AUTH_DISABLED=true with HOST=127.0.0.1 for local dev)");
  }

  // A shared key can leak (browser bundle, shell history); in production the network
  // allowlist is the second factor that keeps a leaked key from aiming the scanner.
  // Keyed on the bind address, not NODE_ENV: a deployment that forgets NODE_ENV must not fail open.
  if (!bindsLoopback && env.NODE_ENV !== "test" && env.API_IP_ALLOWLIST.length === 0) {
    throw new Error("API_IP_ALLOWLIST is required when HOST is not loopback (VPN / office ranges allowed to reach the API)");
  }

  const apiKeys = env.API_KEYS.map((entry) => {
    const separator = entry.indexOf(":");
    if (separator <= 0 || separator === entry.length - 1) {
      throw new Error("API_KEYS entries must look like keyId:secret");
    }
    const secret = entry.slice(separator + 1);
    if (secret.length < 24) {
      throw new Error("API_KEYS secrets must be at least 24 characters");
    }
    return { id: entry.slice(0, separator), secret };
  });

  return {
    ...env,
    mongoUrl,
    apiKeys,
    corsOrigins: env.CORS_ORIGINS.length ? env.CORS_ORIGINS : ["http://localhost:5173"],
  };
}

const env = loadEnv();

module.exports = { env, loadEnv };
