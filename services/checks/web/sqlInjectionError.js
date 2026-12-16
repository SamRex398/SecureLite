const { defineCheck, formatExchange } = require("../framework");

/** Database error signatures specific enough that ordinary page text will not match them. */
const SQL_ERRORS = [
  { db: "MySQL", pattern: /You have an error in your SQL syntax|Warning: mysqli?_|MySqlException|com\.mysql\.jdbc/i },
  { db: "PostgreSQL", pattern: /PG::SyntaxError|pg_query\(\)|unterminated quoted string at or near|syntax error at or near "/i },
  { db: "MSSQL", pattern: /Unclosed quotation mark after the character string|Microsoft OLE DB Provider for SQL Server|System\.Data\.SqlClient\.SqlException/i },
  { db: "Oracle", pattern: /\bORA-0\d{4}\b|quoted string not properly terminated/i },
  { db: "SQLite", pattern: /SQLite3::SQLException|SQLITE_ERROR|sqlite3\.OperationalError|unrecognized token:/i },
  { db: "Generic", pattern: /SQLSTATE\[\w+\]|JDBC.*SQLException|ODBC SQL Server Driver/i },
];

function sqlErrorIn(body) {
  return SQL_ERRORS.find((entry) => entry.pattern.test(body)) || null;
}

function withParam(baseUrl, name, value) {
  const url = new URL(baseUrl);
  url.searchParams.set(name, value);
  return url.href;
}

/**
 * Differential test: the original value must be clean, value+' must raise a
 * database error, and value+'' (balanced) must be clean again. Only that
 * pattern is reported, which removes pages that always print SQL-ish text.
 */
async function differential(ctx, baseUrl, param, original) {
  const get = (value, label) => ctx.http.request({ url: withParam(baseUrl, param, value), purpose: `sqli ${label} ${param}` });
  const clean = await get(original, "baseline");
  if (sqlErrorIn(clean.body)) return null;
  const broken = await get(`${original}'`, "single-quote");
  const error = sqlErrorIn(broken.body);
  if (!error) return null;
  const balanced = await get(`${original}''`, "balanced-quote");
  if (sqlErrorIn(balanced.body)) return null;
  return { db: error.db, response: broken, url: withParam(baseUrl, param, `${original}'`) };
}

module.exports = defineCheck({
  id: "sqli-error-based",
  name: "Error-based SQL injection (differential)",
  description: "Injects a single quote into each query parameter and reports database errors that a balanced quote removes.",
  phase: "checks",
  intensity: "safe-active",
  targetKinds: ["web"],
  cwe: "CWE-89",
  owasp: "A03:2021 Injection",
  timeoutMs: 120_000,
  async run(ctx) {
    const base = new URL(ctx.target.baseUrl);
    const params = [...new Set(base.searchParams.keys())];
    if (!params.length) return { status: "not_applicable" };

    for (const param of params) {
      const original = base.searchParams.get(param) || "1";
      let result;
      try {
        result = await differential(ctx, base.href, param, original);
      } catch (error) {
        ctx.log.debug("sqli probe failed", { param, code: error.code });
        continue;
      }
      if (!result) continue;

      ctx.report({
        type: "sqli",
        key: `sqli:${base.pathname}:${param}`,
        title: `SQL injection in parameter "${param}" (${result.db} error-based)`,
        severity: "high",
        confidence: "firm",
        endpoint: `${base.origin}${base.pathname}?${param}=`,
        evidence: `Appending ' to "${param}" produced a ${result.db} error that disappeared with a balanced quote ('').`,
        remediation: "Use parameterised queries or prepared statements for every database call; never concatenate input into SQL.",
        replay: { param, original },
        ...formatExchange(result.response, { url: result.url }),
      });
    }
    return undefined;
  },
  async verify(ctx, finding) {
    const { param, original } = finding.replay || {};
    if (!param) return "unchanged";
    const result = await differential(ctx, ctx.target.baseUrl, param, original);
    return result ? "confirmed" : "not_reproduced";
  },
});
