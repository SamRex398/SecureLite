const { defineCheck, formatExchange } = require("../framework");
const { randomToken } = require("../../../utils/helpers");

const COMMON_PARAMS = ["next", "url", "redirect", "redirect_uri", "return", "returnUrl", "return_to", "continue", "dest", "goto"];

// .invalid is reserved (RFC 2606): it can never resolve, so the probe can never send anyone anywhere.
function canaryHost() {
  return `${randomToken(5)}.securelite-redirect.invalid`;
}

async function probe(ctx, baseUrl, param) {
  const host = canaryHost();
  const url = new URL(baseUrl);
  url.searchParams.set(param, `https://${host}/`);
  const response = await ctx.http.request({ url: url.href, maxRedirects: 0, purpose: `open redirect ${param}` });
  const location = String(response.headers.location || "");
  let redirectedHost = "";
  try {
    redirectedHost = location ? new URL(location, url).hostname : "";
  } catch {
    redirectedHost = "";
  }
  return { url: url.href, response, location, vulnerable: response.status >= 300 && response.status < 400 && redirectedHost === host };
}

module.exports = defineCheck({
  id: "open-redirect",
  name: "Open redirect",
  description: "Supplies an unresolvable external URL to redirect-style parameters and checks the Location header.",
  phase: "checks",
  intensity: "safe-active",
  targetKinds: ["web"],
  cwe: "CWE-601",
  owasp: "A01:2021 Broken Access Control",
  async run(ctx) {
    const base = new URL(ctx.target.baseUrl);
    const params = [...new Set([...base.searchParams.keys(), ...COMMON_PARAMS])];
    for (const param of params) {
      let result;
      try {
        result = await probe(ctx, base.href, param);
      } catch (error) {
        ctx.log.debug("redirect probe failed", { param, code: error.code });
        continue;
      }
      if (!result.vulnerable) continue;
      ctx.report({
        type: "open-redirect",
        key: `redirect:${base.pathname}:${param}`,
        title: `Open redirect via parameter "${param}"`,
        severity: "medium",
        confidence: "firm",
        endpoint: `${base.origin}${base.pathname}?${param}=`,
        evidence: `Responded ${result.response.status} with Location: ${result.location}`,
        remediation: "Redirect only to relative paths or an allow-list of destinations; reject absolute external URLs.",
        replay: { param },
        ...formatExchange(result.response, { url: result.url }),
      });
    }
  },
  async verify(ctx, finding) {
    if (!finding.replay?.param) return "unchanged";
    const result = await probe(ctx, ctx.target.baseUrl, finding.replay.param);
    return result.vulnerable ? "confirmed" : "not_reproduced";
  },
});
