const { defineCheck } = require("../framework");

const LEGACY_PROTOCOLS = ["TLSv1", "TLSv1.1"];

module.exports = defineCheck({
  id: "tls-certificate",
  name: "TLS certificate and legacy protocol support",
  description: "Validates the certificate (trust, expiry, hostname, key size) and probes for TLS 1.0/1.1 support.",
  phase: "checks",
  intensity: "passive",
  targetKinds: ["web"],
  cwe: "CWE-295",
  owasp: "A02:2021 Cryptographic Failures",
  async run(ctx) {
    const base = new URL(ctx.target.baseUrl);
    if (base.protocol !== "https:") return;
    const host = base.hostname.replace(/^\[|\]$/g, "");
    const port = Number(base.port || 443);
    const endpoint = `${host}:${port}`;
    const tls = await ctx.net.inspectTls(host, port);
    ctx.output.tls = tls;

    if (!tls.present) {
      ctx.report({ type: "tls", key: "no-certificate", title: "No TLS certificate presented", severity: "high",
        confidence: "firm", endpoint, evidence: `TLS handshake with ${endpoint} did not complete.`,
        remediation: "Configure TLS with a valid certificate on the HTTPS service." });
      return;
    }

    const report = (key, title, severity, evidence, remediation, cwe) =>
      ctx.report({ type: "tls", key, title, severity, confidence: "confirmed", endpoint, evidence, remediation, cwe });

    if (tls.daysRemaining !== null && tls.daysRemaining < 0) {
      report("expired", "TLS certificate has expired", "high", `Certificate expired on ${tls.validTo.toISOString()}.`,
        "Renew the certificate immediately and automate renewal (e.g. ACME).", "CWE-298");
    } else if (tls.daysRemaining !== null && tls.daysRemaining <= 30) {
      report("expiring", "TLS certificate expires within 30 days", tls.daysRemaining <= 7 ? "medium" : "low",
        `${tls.daysRemaining} day(s) remain (valid to ${tls.validTo.toISOString()}).`,
        "Renew the certificate before it expires and automate renewal.", "CWE-298");
    }

    if (!tls.trusted && tls.trustError !== "CERT_HAS_EXPIRED") {
      report("untrusted", tls.selfSigned ? "Self-signed TLS certificate" : "TLS certificate is not trusted", "medium",
        `Trust validation failed: ${tls.trustError || "unknown reason"}. Issuer: ${tls.issuer}.`,
        "Use a certificate from a publicly trusted CA and serve the complete intermediate chain.", "CWE-295");
    }

    if (!tls.hostnameMatches && !/^[\d.]+$|:/.test(host)) {
      report("hostname-mismatch", "TLS certificate does not match the hostname", "medium",
        `Certificate names: ${tls.subjectAltNames.join(", ") || tls.subject}.`,
        "Issue a certificate whose SAN list covers this hostname.", "CWE-297");
    }

    if (tls.keyType === "RSA" && tls.keyBits && tls.keyBits < 2048) {
      report("weak-key", "TLS certificate key is shorter than 2048 bits", "medium", `Key size: ${tls.keyBits} bits.`,
        "Reissue the certificate with an RSA key of at least 2048 bits or an ECDSA P-256 key.", "CWE-326");
    }

    const legacy = [];
    for (const version of LEGACY_PROTOCOLS) {
      if (await ctx.net.supportsTlsVersion(host, port, version)) legacy.push(version);
    }
    ctx.output.legacyProtocols = legacy;
    if (legacy.length) {
      report("legacy-protocols", "Legacy TLS protocol versions are enabled", "medium",
        `Server completed handshakes using ${legacy.join(" and ")}.`,
        "Disable TLS 1.0 and 1.1; allow only TLS 1.2 and 1.3.", "CWE-326");
    }
  },
});
