const { ValidationError } = require("../utils/errors");

/**
 * Validates req.body / req.params / req.query against strict zod schemas and
 * replaces them with the parsed values, so controllers only see typed input.
 */
function validate({ body, params, query } = {}) {
  return (req, _res, next) => {
    const parts = [
      ["body", body],
      ["params", params],
      ["query", query],
    ];

    for (const [part, schema] of parts) {
      if (!schema) continue;
      const result = schema.safeParse(req[part] ?? {});
      if (!result.success) {
        return next(
          new ValidationError(
            `Invalid request ${part}`,
            result.error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message })),
          ),
        );
      }
      // Express 5 exposes req.query as a getter, so store parsed values separately.
      req.validated = { ...(req.validated || {}), [part]: result.data };
    }
    return next();
  };
}

module.exports = { validate };
