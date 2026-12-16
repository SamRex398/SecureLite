/**
 * Standalone HTML report. Every interpolated value passes through escapeHtml:
 * target responses, titles and evidence are attacker-controlled. Served with
 * a CSP that forbids scripts, so even a missed escape cannot execute.
 */
const { escapeHtml: e } = require("../../utils/sanitize");

const SEVERITY_COLOURS = { critical: "#991b1b", high: "#c2410c", medium: "#a16207", low: "#1d4ed8", info: "#475569" };

function list(items) {
  return items.length ? `<ul>${items.map((item) => `<li>${e(item)}</li>`).join("")}</ul>` : "<p class=\"muted\">None</p>";
}

function findingSection(finding, index) {
  const colour = SEVERITY_COLOURS[finding.severity] || "#475569";
  const detail = finding.evidenceDetail || {};
  return `<section class="finding">
  <h3><span class="badge" style="background:${colour}">${e(finding.severity)}</span> ${index + 1}. ${e(finding.title)}</h3>
  <p class="meta">Confidence: <strong>${e(finding.confidence)}</strong>${finding.verified ? " (verified by replay)" : ""}
    · Status: ${e(finding.lifecycle)} · ${e(finding.cwe)} · ${e(finding.owasp)}</p>
  ${finding.description ? `<p>${e(finding.description)}</p>` : ""}
  <h4>Affected</h4>${list(finding.affected || [finding.endpoint])}
  <h4>Evidence</h4><p>${e(finding.evidence)}</p>
  ${detail.request ? `<details><summary>Request / response</summary><pre>${e(detail.request)}\n\n${e(detail.response)}</pre></details>` : ""}
  <h4>Remediation</h4><p>${e(finding.remediation)}</p>
  ${finding.references?.length ? `<h4>References</h4>${list(finding.references)}` : ""}
</section>`;
}

function buildHtmlReport(model) {
  const counts = ["critical", "high", "medium", "low", "info"]
    .map((severity) => `<td><span class="badge" style="background:${SEVERITY_COLOURS[severity]}">${severity}</span> ${e(model.counts[severity] || 0)}</td>`)
    .join("");
  const checks = Object.entries(model.checkResults)
    .map(([id, result]) => `<tr><td>${e(id)}</td><td>${e(result.status)}</td><td>${e(result.findings ?? "")}</td></tr>`)
    .join("");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'">
<title>SecureLite report – ${e(model.host)}</title>
<style>
  body { font-family: -apple-system, Segoe UI, Roboto, Arial, sans-serif; margin: 0 auto; max-width: 960px; padding: 32px 16px; color: #0f172a; line-height: 1.5; }
  h1 { margin-bottom: 4px; } h2 { border-bottom: 2px solid #e2e8f0; padding-bottom: 4px; margin-top: 32px; }
  .muted, .meta { color: #64748b; font-size: 14px; }
  .badge { color: #fff; border-radius: 4px; padding: 1px 8px; font-size: 12px; text-transform: uppercase; }
  .band { font-size: 28px; font-weight: 700; }
  table { border-collapse: collapse; width: 100%; } td, th { border: 1px solid #e2e8f0; padding: 6px 8px; text-align: left; font-size: 14px; }
  .finding { border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px 16px; margin: 16px 0; break-inside: avoid; }
  pre { background: #f1f5f9; padding: 12px; overflow-x: auto; white-space: pre-wrap; word-break: break-word; font-size: 12px; }
</style>
</head>
<body>
<h1>Security assessment report</h1>
<p class="muted">${e(model.engagement?.clientName || "")} · ${e(model.engagement?.name || "")} · Report ${e(model.id)} · Generated ${e(model.generatedAt)}</p>

<h2>Executive summary</h2>
<p class="band">Risk band: ${e(model.riskBand)} <span class="muted">(posture score ${e(model.score)}/100)</span></p>
<p>${e(model.summary)}</p>
<table><tr>${counts}</tr></table>
<p class="muted">Scoring model ${e(model.scoringModel)}:</p>${list(model.scoringRationale)}
${model.suppressedCount ? `<p class="muted">${e(model.suppressedCount)} finding(s) were triaged (false positive / accepted risk / won't fix) and are excluded.</p>` : ""}

<h2>Scope and method</h2>
<table>
<tr><th>Target</th><td>${e(model.normalizedTarget)} (${e(model.scanMode)})</td></tr>
<tr><th>Intensity</th><td>${e(model.intensity)}</td></tr>
<tr><th>In scope</th><td>${e((model.engagement?.scope.include || []).join(", "))}</td></tr>
<tr><th>Out of scope</th><td>${e((model.engagement?.scope.exclude || []).join(", ") || "—")}</td></tr>
<tr><th>Scan window</th><td>${e(model.timestamps.startedAt ? new Date(model.timestamps.startedAt).toISOString() : "")} → ${e(model.timestamps.completedAt ? new Date(model.timestamps.completedAt).toISOString() : "")}</td></tr>
<tr><th>Data snapshot</th><td>${e(model.dataSnapshot)}</td></tr>
</table>

<h2>Findings (${e(model.findings.length)})</h2>
${model.findings.map(findingSection).join("\n") || "<p>No open findings.</p>"}

<h2>Recommendations</h2>
${list(model.recommendations)}

<h2>Appendix: checks executed</h2>
<table><tr><th>Check</th><th>Result</th><th>Findings</th></tr>${checks}</table>
</body>
</html>`;
}

/** Response headers for serving the HTML report: no scripts, no framing, no sniffing. */
const HTML_REPORT_HEADERS = {
  "Content-Type": "text/html; charset=utf-8",
  "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; img-src data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Cache-Control": "no-store",
};

module.exports = { buildHtmlReport, HTML_REPORT_HEADERS };
