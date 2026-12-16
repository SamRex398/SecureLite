const { defineCheck, formatExchange } = require("../framework");

const HSTS_MIN_SECONDS = 15_552_000; // 180 days

function parseCsp(header) {
  const directives = new Map();
  for (const part of String(header).split(";")) {
    const [name, ...values] = part.trim().split(/\s+/);
    if (name) directives.set(name.toLowerCase(), values);
  }
  return directives;
}

function analyseCsp(header) {
  const issues = [];
  const csp = parseCsp(header);
  const scriptSources = csp.get("script-src") || csp.get("default-src");

  if (!scriptSources) {
    issues.push({ key: "csp-no-script-src", title: "CSP does not restrict script sources", detail: "Neither script-src nor default-src is set." });
  } else {
    const usesNonceOrHash = scriptSources.some((source) => /^'(nonce|sha256|sha384|sha512)-/.test(source));
    if (scriptSources.includes("'unsafe-inline'") && !usesNonceOrHash) {
      issues.push({ key: "csp-unsafe-inline", title: "CSP allows inline scripts ('unsafe-inline')", detail: "Inline script execution defeats most of CSP's XSS protection." });
    }
    if (scriptSources.includes("'unsafe-eval'")) {
      issues.push({ key: "csp-unsafe-eval", title: "CSP allows eval ('unsafe-eval')", detail: "String-to-code evaluation is permitted." });
    }
    const broad = scriptSources.filter((source) => ["*", "http:", "https:", "data:"].includes(source));
    if (broad.length) {
      issues.push({ key: "csp-broad-source", title: "CSP script sources are overly broad", detail: `Script sources include ${broad.join(", ")}.` });
    }
  }
  if (!csp.has("object-src") && !(csp.get("default-src") || []).includes("'none'")) {
    issues.push({ key: "csp-object-src", title: "CSP does not restrict plugin content (object-src)", detail: "object-src is unset and default-src is not 'none'." });
  }
  return { issues, hasFrameAncestors: csp.has("frame-ancestors") };
}

module.exports = defineCheck({
  id: "security-headers",
  name: "Security headers and CSP quality",
  description: "Evaluates HSTS, CSP quality, clickjacking protection, MIME sniffing and version disclosure headers.",
  phase: "checks",
  intensity: "passive",
  targetKinds: ["web"],
  cwe: "CWE-693",
  owasp: "A05:2021 Security Misconfiguration",
  async run(ctx) {
    const response = await ctx.fetchBase();
    const headers = response.headers;
    const endpoint = response.finalUrl;
    const exchange = formatExchange(response);
    const isHttps = endpoint.startsWith("https://");
    const report = (key, title, severity, evidence, remediation, extra = {}) =>
      ctx.report({ type: "headers", key, title, severity, confidence: "confirmed", endpoint, evidence, remediation, ...exchange, ...extra });

    const cspHeader = headers["content-security-policy"];
    let hasFrameAncestors = false;
    if (!cspHeader) {
      report("csp-missing", "Content-Security-Policy header is missing", "low", "No Content-Security-Policy header in the response.",
        "Define a Content-Security-Policy that restricts script sources (prefer nonces or hashes) and sets object-src 'none' and frame-ancestors.");
    } else {
      const analysis = analyseCsp(cspHeader);
      hasFrameAncestors = analysis.hasFrameAncestors;
      for (const issue of analysis.issues) {
        report(issue.key, issue.title, "low", `${issue.detail} Policy: ${cspHeader}`,
          "Tighten the policy: remove 'unsafe-inline'/'unsafe-eval', use nonces or hashes, and avoid scheme or wildcard sources.");
      }
    }

    if (!hasFrameAncestors && !headers["x-frame-options"]) {
      report("clickjacking", "Page can be framed by other sites (clickjacking)", "low",
        "Neither CSP frame-ancestors nor X-Frame-Options is set.",
        "Add CSP frame-ancestors 'self' (or 'none'); X-Frame-Options: DENY for older browsers.", { cwe: "CWE-1021" });
    }

    if (isHttps) {
      const hsts = headers["strict-transport-security"];
      if (!hsts) {
        report("hsts-missing", "Strict-Transport-Security header is missing", "low", "HTTPS response without HSTS.",
          "Send Strict-Transport-Security: max-age=31536000; includeSubDomains.", { cwe: "CWE-319" });
      } else {
        const maxAge = Number((/max-age=(\d+)/i.exec(hsts) || [])[1] || 0);
        if (maxAge < HSTS_MIN_SECONDS) {
          report("hsts-short", "HSTS max-age is shorter than 180 days", "info", `Strict-Transport-Security: ${hsts}`,
            "Raise max-age to at least 31536000 seconds.", { cwe: "CWE-319" });
        }
      }
    }

    if (String(headers["x-content-type-options"] || "").toLowerCase() !== "nosniff") {
      report("nosniff-missing", "X-Content-Type-Options: nosniff is missing", "info", "Browsers may MIME-sniff responses.",
        "Send X-Content-Type-Options: nosniff on all responses.");
    }

    if (!headers["referrer-policy"]) {
      report("referrer-policy-missing", "Referrer-Policy header is missing", "info", "Full URLs may leak to third parties via Referer.",
        "Send Referrer-Policy: strict-origin-when-cross-origin (or stricter).");
    }

    const disclosed = ["server", "x-powered-by", "x-aspnet-version", "x-aspnetmvc-version"]
      .filter((name) => headers[name] && /\d/.test(String(headers[name])))
      .map((name) => `${name}: ${headers[name]}`);
    if (disclosed.length) {
      report("version-disclosure", "Software versions disclosed in response headers", "info", disclosed.join("; "),
        "Remove or genericise version details from Server and X-Powered-By headers.", { cwe: "CWE-200" });
    }
  },
});
