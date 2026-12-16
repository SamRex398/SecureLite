const { defineCheck, formatExchange } = require("../framework");

/**
 * Each probe has a strict content signature so a generic 200 page (soft 404,
 * SPA fallback) never produces a finding on status code alone.
 */
const PROBES = [
  {
    path: "/.env",
    key: "dotenv",
    title: "Environment file (.env) is publicly readable",
    severity: "critical",
    cwe: "CWE-538",
    matches: (body) => !/<html/i.test(body) && (body.match(/^[A-Z][A-Z0-9_]{2,}=.+$/gm) || []).length >= 2,
    remediation: "Block access to dotfiles at the web server, move .env outside the web root, and rotate every secret it contained.",
  },
  {
    path: "/.git/HEAD",
    key: "git-head",
    title: "Git repository metadata is exposed (.git)",
    severity: "high",
    cwe: "CWE-527",
    matches: (body) => /^ref: refs\/heads\/[\w./-]+\s*$/m.test(body) || /^[0-9a-f]{40}\s*$/.test(body.trim()),
    remediation: "Deny access to /.git at the web server and remove the directory from deployed artifacts; assume source code was disclosed.",
  },
  {
    path: "/.git/config",
    key: "git-config",
    title: "Git configuration file is exposed",
    severity: "high",
    cwe: "CWE-527",
    matches: (body) => /^\[core\]/m.test(body) && /repositoryformatversion/.test(body),
    remediation: "Deny access to /.git and check the config for embedded remote credentials.",
  },
  {
    path: "/server-status",
    key: "apache-server-status",
    title: "Apache server-status page is public",
    severity: "medium",
    cwe: "CWE-200",
    matches: (body) => /Apache Server Status for/i.test(body),
    remediation: "Restrict mod_status to localhost or administrative networks.",
  },
  {
    path: "/phpinfo.php",
    key: "phpinfo",
    title: "phpinfo() output is public",
    severity: "medium",
    cwe: "CWE-200",
    matches: (body) => /<title>phpinfo\(\)<\/title>/i.test(body) || (/PHP Version/i.test(body) && /PHP License/i.test(body)),
    remediation: "Remove phpinfo pages from production.",
  },
  {
    path: "/debug",
    key: "debug-interface",
    title: "Framework debug output is exposed",
    severity: "high",
    cwe: "CWE-489",
    matches: (body) => /Werkzeug Debugger|Traceback \(most recent call last\)|Whoops! There was an error|DEBUG = True|DisallowedHost at/i.test(body),
    remediation: "Disable debug mode in production and restrict debug routes.",
  },
  {
    path: "/actuator/env",
    key: "spring-actuator-env",
    title: "Spring Boot actuator /env endpoint is exposed",
    severity: "high",
    cwe: "CWE-215",
    matches: (body) => /"propertySources"\s*:/.test(body) && /"activeProfiles"/.test(body),
    remediation: "Disable or secure actuator endpoints (management.endpoints.web.exposure.include).",
  },
];

function looksLikeSoft404(response, baseline) {
  if (!baseline || baseline.status !== response.status) return false;
  const delta = Math.abs(baseline.bodyBytes - response.bodyBytes);
  return delta <= Math.max(32, Math.floor(baseline.bodyBytes / 20));
}

module.exports = defineCheck({
  id: "sensitive-files",
  name: "Exposed sensitive files and debug interfaces",
  description: "Requests well-known sensitive paths and reports only content-verified exposures.",
  phase: "checks",
  intensity: "safe-active",
  targetKinds: ["web"],
  cwe: "CWE-538",
  owasp: "A05:2021 Security Misconfiguration",
  async run(ctx) {
    const origin = new URL(ctx.target.baseUrl).origin;
    const baseline = await ctx.notFoundBaseline();

    for (const probe of PROBES) {
      const url = `${origin}${probe.path}`;
      let response;
      try {
        response = await ctx.http.request({ url, maxRedirects: 0, purpose: `sensitive path ${probe.path}` });
      } catch (error) {
        ctx.log.debug("probe failed", { path: probe.path, code: error.code });
        continue;
      }
      if (response.status !== 200 || looksLikeSoft404(response, baseline) || !probe.matches(response.body)) continue;

      ctx.report({
        type: "exposed-endpoint",
        key: probe.key,
        title: probe.title,
        severity: probe.severity,
        confidence: "firm",
        cwe: probe.cwe,
        endpoint: url,
        evidence: `${probe.path} returned 200 and matched the content signature for ${probe.key}.`,
        remediation: probe.remediation,
        replay: { path: probe.path },
        ...formatExchange(response, { url }),
      });
    }
  },
  /** Re-fetches the file; a second signature match makes it confirmed. */
  async verify(ctx, finding) {
    const probe = PROBES.find((entry) => entry.path === finding.replay?.path);
    if (!probe) return "unchanged";
    const response = await ctx.http.request({ url: finding.endpoint, maxRedirects: 0, purpose: "verify sensitive path" });
    return response.status === 200 && probe.matches(response.body) ? "confirmed" : "not_reproduced";
  },
});
