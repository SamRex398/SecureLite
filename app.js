/**
 * HTTP API process. The scan worker is a separate process (worker.js).
 * `createApp` is exported so tests can mount the app without listening.
 */
const express = require("express");
const { env } = require("./config/env");
const { connectDatabase } = require("./config/db");
const { publicRoutes, protectedRoutes } = require("./routes");
const { createApiAuth } = require("./middlewares/apiAuth");
const { rateLimit } = require("./middlewares/rateLimiteMiddleware");
const { errorHandler, notFoundHandler } = require("./middlewares/errorHandler");
const { closeQueue } = require("./jobs/scanQueue");
const { logger } = require("./utils/logger");

function cors(allowedOrigins) {
  return (req, res, next) => {
    const origin = req.headers.origin;
    if (origin && allowedOrigins.includes(origin)) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Vary", "Origin");
      res.setHeader("Access-Control-Allow-Methods", "GET,POST,PATCH,OPTIONS");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type, X-API-Key, X-File-Name");
      res.setHeader("Access-Control-Expose-Headers", "Content-Disposition");
      res.setHeader("Access-Control-Max-Age", "600");
    }
    if (req.method === "OPTIONS") return res.sendStatus(204);
    return next();
  };
}

function securityHeaders(_req, res, next) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.removeHeader("X-Powered-By");
  next();
}

function createApp(config = env) {
  const app = express();
  app.disable("x-powered-by");
  if (config.TRUST_PROXY) app.set("trust proxy", config.TRUST_PROXY);

  app.use(securityHeaders);
  app.use(cors(config.corsOrigins));
  app.use(express.json({ limit: "256kb" }));
  app.use(rateLimit({ windowMs: 60_000, max: 600, keyPrefix: "api" }));

  const auth = createApiAuth({ apiKeys: config.apiKeys, ipAllowlist: config.API_IP_ALLOWLIST, disabled: config.AUTH_DISABLED });
  // Mounted at "/api" and "/" for deployments that proxy under a prefix. "/api" goes first so the
  // root mount's auth layer never intercepts a public "/api/..." route.
  for (const prefix of ["/api", "/"]) {
    app.use(prefix, publicRoutes());
    app.use(prefix, auth, protectedRoutes());
  }

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}

async function start() {
  await connectDatabase(env.mongoUrl);
  const app = createApp();
  const server = app.listen(env.PORT, env.HOST, () => logger.info("api listening", { host: env.HOST, port: env.PORT }));

  const shutdown = (signal) => {
    logger.info("api shutting down", { signal });
    server.close(async () => {
      await closeQueue();
      process.exit(0);
    });
  };
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}

if (require.main === module) {
  start().catch((err) => {
    logger.error("api failed to start", { err });
    process.exit(1);
  });
}

module.exports = { createApp };
