const { defineCheck, formatExchange } = require("../framework");

const PATHS = ["/uploads/", "/assets/", "/images/", "/backup/", "/files/", "/static/"];

function isDirectoryIndex(body) {
  return /<title>\s*Index of \//i.test(body) || /<h1>\s*Index of \//i.test(body) || /<title>\s*Directory listing for \//i.test(body);
}

module.exports = defineCheck({
  id: "directory-listing",
  name: "Directory listing",
  description: "Detects auto-generated directory indexes on common content folders.",
  phase: "checks",
  intensity: "safe-active",
  targetKinds: ["web"],
  cwe: "CWE-548",
  owasp: "A05:2021 Security Misconfiguration",
  async run(ctx) {
    const origin = new URL(ctx.target.baseUrl).origin;
    for (const path of PATHS) {
      const url = `${origin}${path}`;
      let response;
      try {
        response = await ctx.http.request({ url, maxRedirects: 0, purpose: `directory listing ${path}` });
      } catch (error) {
        ctx.log.debug("probe failed", { path, code: error.code });
        continue;
      }
      if (response.status !== 200 || !isDirectoryIndex(response.body)) continue;

      ctx.report({
        type: "exposed-endpoint",
        // One root cause (autoindex enabled) regardless of how many folders show it.
        key: "autoindex",
        title: "Directory listing is enabled",
        severity: "medium",
        confidence: "confirmed",
        endpoint: url,
        evidence: `${path} returned an auto-generated "Index of" page.`,
        remediation: "Disable directory indexes (nginx: autoindex off; Apache: Options -Indexes).",
        ...formatExchange(response, { url }),
      });
    }
  },
});
