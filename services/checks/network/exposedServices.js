const { defineCheck } = require("../framework");

const RISKY = {
  21: { severity: "medium", title: "FTP service is exposed", remediation: "Disable FTP or replace it with SFTP; restrict to trusted sources." },
  23: { severity: "high", title: "Telnet service is exposed", remediation: "Disable Telnet; use SSH with key authentication." },
  445: { severity: "high", title: "SMB service is exposed", remediation: "Block SMB (445) at the perimeter; allow only internal trusted networks." },
  3389: { severity: "medium", title: "RDP service is exposed", remediation: "Put RDP behind a VPN or gateway with MFA; enforce NLA." },
  5900: { severity: "high", title: "VNC service is exposed", remediation: "Do not expose VNC; tunnel through SSH or VPN." },
  2375: { severity: "critical", title: "Docker API (unencrypted) is exposed", remediation: "Never expose the Docker socket over TCP without mutual TLS; bind it locally." },
  2379: { severity: "high", title: "etcd is exposed", remediation: "Restrict etcd to the cluster network and require client certificates." },
  1433: { severity: "high", title: "MSSQL database port is exposed", remediation: "Restrict database ports to application hosts." },
  1521: { severity: "high", title: "Oracle database port is exposed", remediation: "Restrict database ports to application hosts." },
  3306: { severity: "high", title: "MySQL database port is exposed", remediation: "Restrict database ports to application hosts." },
  5432: { severity: "high", title: "PostgreSQL database port is exposed", remediation: "Restrict database ports to application hosts." },
  5984: { severity: "high", title: "CouchDB is exposed", remediation: "Restrict CouchDB to trusted hosts and require authentication." },
  9200: { severity: "high", title: "Elasticsearch HTTP API is exposed", remediation: "Restrict Elasticsearch to trusted hosts and enable security features." },
  11211: { severity: "high", title: "Memcached is exposed", remediation: "Bind Memcached to localhost/private interfaces; disable UDP." },
  27017: { severity: "high", title: "MongoDB port is exposed", remediation: "Bind MongoDB to private interfaces and require authentication." },
  6379: { severity: "high", title: "Redis port is exposed", remediation: "Bind Redis to private interfaces, require AUTH/ACLs and enable protected mode." },
};

module.exports = defineCheck({
  id: "exposed-services",
  name: "Risky exposed services",
  description: "Flags administrative, database and cache services reachable from the scanner, including unauthenticated Redis/Memcached.",
  phase: "checks",
  intensity: "passive",
  targetKinds: ["network"],
  cwe: "CWE-284",
  owasp: "A05:2021 Security Misconfiguration",
  async run(ctx) {
    const services = ctx.shared.get("services") || [];
    const host = ctx.target.host;

    for (const service of services) {
      const endpoint = `${host}:${service.port}`;
      const banner = service.banner || "";

      if (service.port === 6379 && /^\+PONG/.test(banner)) {
        ctx.report({ type: "network", key: "redis-noauth", title: "Redis accepts unauthenticated commands", severity: "critical",
          confidence: "confirmed", cwe: "CWE-306", endpoint, evidence: "PING was answered with +PONG without authentication.",
          remediation: RISKY[6379].remediation });
        continue;
      }
      if (service.port === 11211 && /^VERSION /m.test(banner)) {
        ctx.report({ type: "network", key: "memcached-noauth", title: "Memcached answers unauthenticated commands", severity: "high",
          confidence: "confirmed", cwe: "CWE-306", endpoint, evidence: `version command answered: ${banner.slice(0, 80)}`,
          remediation: RISKY[11211].remediation });
        continue;
      }

      const template = RISKY[service.port];
      if (!template) continue;
      const identified = Boolean(service.product) || banner.length > 0;
      ctx.report({
        type: "network",
        key: `exposed:${service.port}`,
        title: template.title,
        severity: template.severity,
        // An open port alone may be a different service; a matching banner confirms it.
        confidence: identified ? "confirmed" : "tentative",
        endpoint,
        evidence: `${service.product || service.name} reachable on ${endpoint}${banner ? `; banner: ${banner.slice(0, 120)}` : ""}`,
        remediation: template.remediation,
      });
    }
  },
});
