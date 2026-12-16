const { defineCheck, formatExchange } = require("../framework");
const { randomToken } = require("../../../utils/helpers");

function withParam(baseUrl, name, value) {
  const url = new URL(baseUrl);
  url.searchParams.set(name, value);
  return url.href;
}

/** Sends a marker wrapped in HTML metacharacters and reports when they come back unencoded. */
async function probe(ctx, baseUrl, param) {
  const token = `sl${randomToken(4)}`;
  const payload = `${token}"'<sl${token}>`;
  const url = withParam(baseUrl, param, payload);
  const response = await ctx.http.request({ url, purpose: `reflection probe ${param}` });
  const isHtml = /html/i.test(String(response.headers["content-type"] || ""));
  return {
    url,
    response,
    reflected: response.body.includes(token),
    unencoded: isHtml && response.body.includes(`<sl${token}>`),
  };
}

module.exports = defineCheck({
  id: "reflected-input",
  name: "Reflected input and reflected XSS candidates",
  description: "Checks whether query parameters are reflected, and whether HTML metacharacters survive unencoded.",
  phase: "checks",
  intensity: "safe-active",
  targetKinds: ["web"],
  cwe: "CWE-79",
  owasp: "A03:2021 Injection",
  async run(ctx) {
    const base = new URL(ctx.target.baseUrl);
    const params = [...new Set(base.searchParams.keys())];
    if (!params.length) return { status: "not_applicable" };

    for (const param of params) {
      let result;
      try {
        result = await probe(ctx, base.href, param);
      } catch (error) {
        ctx.log.debug("reflection probe failed", { param, code: error.code });
        continue;
      }
      const common = { endpoint: `${base.origin}${base.pathname}?${param}=`, replay: { param }, ...formatExchange(result.response, { url: result.url }) };

      if (result.unencoded) {
        ctx.report({ ...common, type: "xss", key: `xss:${base.pathname}:${param}`,
          title: `Reflected XSS candidate in parameter "${param}"`, severity: "medium", confidence: "firm",
          evidence: `An HTML tag injected through "${param}" was returned unencoded in an HTML response. Script execution not yet confirmed in a browser.`,
          remediation: "Context-encode all reflected data (HTML, attribute, JS, URL contexts) and add a strict CSP." });
      } else if (result.reflected) {
        // Safely encoded reflection is attack surface for later checks, not a finding.
        ctx.output.reflectedParams = [...(ctx.output.reflectedParams || []), `${base.pathname}?${param}`];
      }
    }
    return undefined;
  },
  /** Repeats the probe with a fresh token. Stays "firm": only browser execution (roadmap §3) can confirm XSS. */
  async verify(ctx, finding) {
    if (finding.type !== "xss" || !finding.replay?.param) return "unchanged";
    const result = await probe(ctx, ctx.target.baseUrl, finding.replay.param);
    return result.unencoded ? "firm" : "not_reproduced";
  },
});
