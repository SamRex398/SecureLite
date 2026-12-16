/**
 * Typed domain errors. The central error handler maps `status`/`code` to the
 * HTTP response, so controllers throw these instead of shaping responses.
 */
class AppError extends Error {
  constructor(message, { status = 500, code = "internal_error", details } = {}) {
    super(message);
    this.name = this.constructor.name;
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

class ValidationError extends AppError {
  constructor(message, details) {
    super(message, { status: 400, code: "validation_failed", details });
  }
}

class UnauthorizedError extends AppError {
  constructor(message = "Authentication required") {
    super(message, { status: 401, code: "unauthorized" });
  }
}

class NotFoundError extends AppError {
  constructor(resource = "Resource") {
    super(`${resource} not found`, { status: 404, code: "not_found" });
  }
}

class ConflictError extends AppError {
  constructor(message) {
    super(message, { status: 409, code: "conflict" });
  }
}

class ScopeViolationError extends AppError {
  constructor(message, details) {
    super(message, { status: 403, code: "out_of_scope", details });
  }
}

class PolicyError extends AppError {
  constructor(message, code = "policy_violation") {
    super(message, { status: 422, code });
  }
}

class ServiceUnavailableError extends AppError {
  constructor(message) {
    super(message, { status: 503, code: "service_unavailable" });
  }
}

/** Raised inside a running scan when it must stop (cancel, kill switch, window closed). */
class ScanAbortedError extends AppError {
  constructor(reason) {
    super(`Scan aborted: ${reason}`, { status: 409, code: "scan_aborted" });
    this.reason = reason;
  }
}

/** Raised when the target stops responding normally and the scan must back off for good. */
class TargetDegradedError extends AppError {
  constructor(host, failures) {
    super(`Target ${host} degraded after ${failures} consecutive failures`, {
      status: 503,
      code: "target_degraded",
    });
    this.host = host;
  }
}

class CheckTimeoutError extends AppError {
  constructor(label, ms) {
    super(`${label} timed out after ${ms}ms`, { status: 504, code: "timeout" });
  }
}

module.exports = {
  AppError,
  ValidationError,
  UnauthorizedError,
  NotFoundError,
  ConflictError,
  ScopeViolationError,
  PolicyError,
  ServiceUnavailableError,
  ScanAbortedError,
  TargetDegradedError,
  CheckTimeoutError,
};
