/**
 * Server-side PDF report (pdfkit). Text is drawn as text, never interpreted,
 * so target-controlled content cannot inject markup. Optional password
 * protection uses the PDF standard security handler (AES-128).
 */
const PDFDocument = require("pdfkit");

const COLOURS = { critical: "#991b1b", high: "#c2410c", medium: "#a16207", low: "#1d4ed8", info: "#475569" };
const SEVERITIES = ["critical", "high", "medium", "low", "info"];

function heading(doc, text) {
  if (doc.y > doc.page.height - 150) doc.addPage();
  doc.moveDown(0.8).font("Helvetica-Bold").fontSize(15).fillColor("#0f172a").text(text);
  doc.moveTo(doc.page.margins.left, doc.y + 2).lineTo(doc.page.width - doc.page.margins.right, doc.y + 2).strokeColor("#e2e8f0").stroke();
  doc.moveDown(0.5).font("Helvetica").fontSize(10).fillColor("#0f172a");
}

function labelled(doc, label, value) {
  doc.font("Helvetica-Bold").text(`${label}: `, { continued: true }).font("Helvetica").text(String(value ?? ""));
}

function cover(doc, model) {
  doc.font("Helvetica-Bold").fontSize(26).fillColor("#0f172a").text("Security Assessment Report", { align: "left" });
  doc.moveDown(0.5).font("Helvetica").fontSize(13).fillColor("#334155");
  doc.text(model.engagement?.clientName || "");
  doc.text(model.engagement?.name || "");
  doc.moveDown(2).fontSize(11);
  labelled(doc, "Target", model.normalizedTarget);
  labelled(doc, "Report ID", model.id);
  labelled(doc, "Completed", model.timestamps.completedAt ? new Date(model.timestamps.completedAt).toISOString() : "n/a");
  labelled(doc, "Generated", model.generatedAt);
  doc.moveDown(2).font("Helvetica-Bold").fontSize(20).fillColor(COLOURS[(model.riskBand || "").toLowerCase()] || "#0f172a")
    .text(`Risk band: ${model.riskBand}`);
  doc.font("Helvetica").fontSize(12).fillColor("#334155").text(`Posture score ${model.score}/100`);
  doc.moveDown(4).fontSize(9).fillColor("#64748b")
    .text("CONFIDENTIAL. Prepared for the named client under a signed testing authorisation. Do not distribute further without the client's consent.");
}

function summary(doc, model) {
  heading(doc, "Executive summary");
  doc.text(model.summary || "");
  doc.moveDown(0.5);
  for (const severity of SEVERITIES) {
    doc.fillColor(COLOURS[severity]).font("Helvetica-Bold").text(`${severity.toUpperCase()}: `, { continued: true })
      .fillColor("#0f172a").font("Helvetica").text(String(model.counts[severity] || 0));
  }
  doc.moveDown(0.5).font("Helvetica-Oblique").fillColor("#475569").text(`Scoring model ${model.scoringModel}`);
  for (const line of model.scoringRationale) doc.font("Helvetica").text(`• ${line}`);
  if (model.suppressedCount) doc.text(`• ${model.suppressedCount} triaged finding(s) excluded from this report.`);
  doc.fillColor("#0f172a");
}

function scope(doc, model) {
  heading(doc, "Scope and method");
  labelled(doc, "Scan mode", model.scanMode);
  labelled(doc, "Intensity", model.intensity);
  labelled(doc, "In scope", (model.engagement?.scope.include || []).join(", "));
  labelled(doc, "Out of scope", (model.engagement?.scope.exclude || []).join(", ") || "none");
  labelled(doc, "Vulnerability data snapshot", model.dataSnapshot || "n/a");
}

function findings(doc, model) {
  heading(doc, `Findings (${model.findings.length})`);
  if (!model.findings.length) doc.text("No open findings.");
  model.findings.forEach((finding, index) => {
    if (doc.y > doc.page.height - 200) doc.addPage();
    doc.moveDown(0.6).font("Helvetica-Bold").fontSize(12).fillColor(COLOURS[finding.severity])
      .text(`${index + 1}. [${finding.severity.toUpperCase()}] ${finding.title}`);
    doc.font("Helvetica").fontSize(9).fillColor("#475569")
      .text(`Confidence: ${finding.confidence}${finding.verified ? " (verified)" : ""} · Status: ${finding.lifecycle} · ${finding.cwe} · ${finding.owasp}`);
    doc.fontSize(10).fillColor("#0f172a");
    if (finding.description) doc.moveDown(0.3).text(finding.description);
    doc.moveDown(0.3);
    labelled(doc, "Affected", (finding.affected || [finding.endpoint]).join(", "));
    labelled(doc, "Evidence", finding.evidence);
    if (finding.evidenceDetail?.request) {
      doc.moveDown(0.3).font("Courier").fontSize(8).fillColor("#334155")
        .text(`${finding.evidenceDetail.request}\n${finding.evidenceDetail.response}`.slice(0, 1800));
      doc.font("Helvetica").fontSize(10).fillColor("#0f172a");
    }
    labelled(doc, "Remediation", finding.remediation);
    if (finding.references?.length) labelled(doc, "References", finding.references.join(" "));
  });
}

function appendix(doc, model) {
  heading(doc, "Appendix: checks executed");
  for (const [id, result] of Object.entries(model.checkResults)) {
    doc.text(`${id}: ${result.status}${result.findings ? ` (${result.findings} finding(s))` : ""}`);
  }
}

/** @returns {Promise<Buffer>} */
function buildPdfReport(model, { password } = {}) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: "A4",
      margin: 50,
      bufferPages: true,
      info: { Title: `Security assessment – ${model.host}`, Author: "SecureLite", Subject: model.engagement?.name || "" },
      ...(password
        ? { userPassword: password, ownerPassword: password, pdfVersion: "1.7", permissions: { printing: "highResolution", copying: false, modifying: false } }
        : {}),
    });
    const chunks = [];
    doc.on("data", (chunk) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    cover(doc, model);
    doc.addPage();
    summary(doc, model);
    scope(doc, model);
    findings(doc, model);
    heading(doc, "Recommendations");
    model.recommendations.forEach((item, index) => doc.text(`${index + 1}. ${item}`));
    appendix(doc, model);

    const range = doc.bufferedPageRange();
    for (let page = range.start; page < range.start + range.count; page += 1) {
      doc.switchToPage(page);
      doc.font("Helvetica").fontSize(8).fillColor("#94a3b8")
        .text(`SecureLite · Confidential · Page ${page + 1} of ${range.count}`, 50, doc.page.height - 35, { align: "center", lineBreak: false });
    }
    doc.end();
  });
}

module.exports = { buildPdfReport };
