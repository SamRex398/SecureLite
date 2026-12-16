const mongoose = require("mongoose");
const { AppError } = require("../utils/errors");
const { logger } = require("../utils/logger");

/** Central mapping from thrown errors to HTTP responses. Internal details never reach the client. */
function errorHandler(err, req, res, _next) {
  if (err instanceof AppError) {
    if (err.status >= 500) logger.error("request failed", { path: req.path, err });
    return res.status(err.status).json({
      success: false,
      code: err.code,
      message: err.message,
      ...(err.details ? { details: err.details } : {}),
    });
  }

  if (err instanceof mongoose.Error.CastError) {
    return res.status(404).json({ success: false, code: "not_found", message: "Resource not found" });
  }

  if (err?.type === "entity.parse.failed") {
    return res.status(400).json({ success: false, code: "invalid_json", message: "Malformed JSON body" });
  }

  if (err?.type === "entity.too.large") {
    return res.status(413).json({ success: false, code: "payload_too_large", message: "Request body too large" });
  }

  logger.error("unhandled error", { path: req.path, method: req.method, err });
  return res.status(500).json({ success: false, code: "internal_error", message: "Internal server error" });
}

function notFoundHandler(req, res) {
  res.status(404).json({ success: false, code: "not_found", message: "Route not found" });
}

module.exports = { errorHandler, notFoundHandler };
