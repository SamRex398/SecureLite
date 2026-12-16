const { defineCheck, formatExchange } = require("../framework");
const { ScopeViolationError } = require("../../../utils/errors");

module.exports = defineCheck({
  id: "https-enforcement",
  name: "HTTPS availability and HTTP redirect",
  description: "Checks that the site is served over HTTPS and that plain HTTP redirects to HTTPS.",
  phase: "checks",
  intensity: "safe-active",
  targetKinds: ["web"],
  cwe: "CWE-319",
  owasp: "A02:2021 Cryptographic Failures",
  async run(ctx) {
    const base = new URL(ctx.target.baseUrl);
    const httpsUrl = new URL(base.href);
    httpsUrl.protocol = "https:";
    const httpUrl = new URL(base.href);
    httpUrl.protocol = "http:";
    if (base.port === "443" || base.port === "80") {
      httpsUrl.port = "";
      httpUrl.port = "";
    }

    let httpsWorks = false;
    try {
      const response = await ctx.http.request({ url: httpsUrl.href, maxRedirects: 5, purpose: "https availability" });
      httpsWorks = response.finalUrl.startsWith("https://");
      if (!httpsWorks) {
        ctx.report({ type: "https", key: "https-downgrade", title: "HTTPS request is redirected to plain HTTP",
          severity: "high", confidence: "confirmed", endpoint: httpsUrl.href,
          evidence: `Redirect chain ended at ${response.finalUrl}`,
          remediation: "Serve all content over HTTPS and never redirect HTTPS requests to HTTP.",
          ...formatExchange(response) });
      }
    } catch (error) {
      if (error instanceof ScopeViolationError) throw error;
    }

    let httpResponse;
    try {
      httpResponse = await ctx.http.request({ url: httpUrl.href, maxRedirects: 0, purpose: "http redirect" });
    } catch (error) {
      // Port 80 closed is a valid, secure configuration; an http:// origin outside scope is simply not tested.
      if (error instanceof ScopeViolationError) ctx.log.info("http origin not in scope; redirect test skipped");
      httpResponse = null;
    }

    if (!httpsWorks && httpResponse) {
      ctx.report({ type: "https", key: "no-https", title: "Site is not available over HTTPS",
        severity: "high", confidence: "confirmed", endpoint: httpUrl.href,
        evidence: `HTTPS request to ${httpsUrl.host} failed while HTTP answered with ${httpResponse.status}`,
        remediation: "Enable TLS with a trusted certificate and serve the site over HTTPS.",
        ...formatExchange(httpResponse, { url: httpUrl.href }) });
      return;
    }

    if (httpsWorks && httpResponse) {
      const location = String(httpResponse.headers.location || "");
      const redirectsToHttps = httpResponse.status >= 300 && httpResponse.status < 400 && location.startsWith("https://");
      if (!redirectsToHttps) {
        ctx.report({ type: "https", key: "no-http-redirect", title: "Plain HTTP does not redirect to HTTPS",
          severity: "low", confidence: "confirmed", endpoint: httpUrl.href,
          evidence: `HTTP responded ${httpResponse.status}${location ? ` with Location ${location}` : ""}`,
          remediation: "Redirect every HTTP request to the HTTPS equivalent (301) and enable HSTS.",
          ...formatExchange(httpResponse, { url: httpUrl.href }) });
      }
    }
  },
});
