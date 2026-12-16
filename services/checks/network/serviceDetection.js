const { defineCheck } = require("../framework");
const { EMPTY_TLS } = require("../../net/guardedNet");

const HTTP_PORTS = new Set([80, 3000, 5601, 8080, 9000, 9200, 5984, 2375]);
const HTTPS_PORTS = new Set([443, 8443, 6443]);
const TLS_WRAPPED = new Set([465, 636, 993, 995]);
// Protocols where the client must speak first; the probe is harmless (no auth, no writes).
const PROBES = { 6379: "PING\r\n", 11211: "version\r\n" };

const PRODUCT_PATTERNS = [
  { re: /Apache\/([\d.]+)/i, product: "Apache" },
  { re: /nginx\/([\d.]+)/i, product: "nginx" },
  { re: /Microsoft-IIS\/([\d.]+)/i, product: "Microsoft-IIS" },
  { re: /OpenSSH[_-]([\w.]+)/i, product: "OpenSSH" },
  { re: /vsFTPd ([\d.]+)/i, product: "vsftpd" },
  { re: /ProFTPD ([\d.]+)/i, product: "ProFTPD" },
  { re: /Postfix/i, product: "Postfix" },
  { re: /Exim ([\d.]+)/i, product: "Exim" },
  { re: /^VERSION ([\d.]+)/m, product: "Memcached" },
  { re: /([\d.]+)-MariaDB/i, product: "MariaDB" },
  { re: /\n([5-9]\.\d+\.\d+)[\w.-]*\0/, product: "MySQL" },
];

function identify(text, fallbackName) {
  for (const { re, product } of PRODUCT_PATTERNS) {
    const match = re.exec(text);
    if (match) return { product, version: match[1] && /\d/.test(match[1]) ? match[1].replace(/p\d+$/, "") : "" };
  }
  return { product: "", version: "", name: fallbackName };
}

module.exports = defineCheck({
  id: "service-detection",
  name: "Service and version detection",
  description: "Banner grabbing and HTTP/TLS fingerprinting on discovered open ports.",
  phase: "discovery",
  intensity: "safe-active",
  targetKinds: ["network"],
  timeoutMs: 180_000,
  async run(ctx) {
    const openPorts = ctx.shared.get("openPorts") || [];
    const host = ctx.target.host;
    const hostForUrl = host.includes(":") ? `[${host}]` : host;
    const services = [];

    for (const { port, probableService } of openPorts) {
      const service = { name: probableService, port, protocol: "tcp", state: "open", product: "", version: "", banner: "", server: "", tls: { ...EMPTY_TLS } };
      try {
        if (HTTP_PORTS.has(port) || HTTPS_PORTS.has(port)) {
          const scheme = HTTPS_PORTS.has(port) ? "https" : "http";
          const response = await ctx.http.request({ url: `${scheme}://${hostForUrl}:${port}/`, maxRedirects: 0, purpose: "service fingerprint" });
          service.server = String(response.headers.server || "");
          service.banner = [service.server, response.headers["x-powered-by"]].filter(Boolean).join(" | ");
          if (scheme === "https") service.tls = await ctx.net.inspectTls(host, port);
        } else {
          service.banner = await ctx.net.grabBanner(host, port, { probe: PROBES[port] ?? "", useTls: TLS_WRAPPED.has(port) });
        }
      } catch (error) {
        ctx.log.debug("service probe failed", { port, code: error.code });
      }
      Object.assign(service, identify(`${service.server}\n${service.banner}`, probableService));
      service.name = service.name || probableService;
      services.push(service);
    }

    ctx.shared.set("services", services);
    ctx.output.services = services;
  },
});
