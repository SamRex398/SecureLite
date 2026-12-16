const { defineCheck } = require("../framework");

/** Top TCP ports for exposure review. Full 65k and UDP scans need a native engine (roadmap section 6). */
const TOP_PORTS = {
  21: "ftp", 22: "ssh", 23: "telnet", 25: "smtp", 53: "dns", 80: "http", 110: "pop3", 111: "rpcbind",
  135: "msrpc", 139: "netbios", 143: "imap", 389: "ldap", 443: "https", 445: "smb", 465: "smtps",
  587: "submission", 636: "ldaps", 993: "imaps", 995: "pop3s", 1433: "mssql", 1521: "oracle",
  2375: "docker", 2379: "etcd", 3000: "http-alt", 3306: "mysql", 3389: "rdp", 5432: "postgresql",
  5601: "kibana", 5672: "amqp", 5900: "vnc", 5984: "couchdb", 6379: "redis", 6443: "kubernetes",
  8080: "http-alt", 8443: "https-alt", 9000: "http-alt", 9200: "elasticsearch", 11211: "memcached",
  27017: "mongodb",
};

module.exports = defineCheck({
  id: "port-discovery",
  name: "TCP port discovery (top ports)",
  description: "TCP connect probes against the most commonly exposed service ports.",
  phase: "discovery",
  intensity: "safe-active",
  targetKinds: ["network"],
  timeoutMs: 180_000,
  async run(ctx) {
    const ports = Object.keys(TOP_PORTS).map(Number);
    // The per-host throttle bounds real concurrency; Promise.all just queues every probe.
    const results = await Promise.all(
      ports.map(async (port) => ({ port, state: await ctx.net.probeTcp(ctx.target.host, port), probableService: TOP_PORTS[port] })),
    );
    const open = results.filter((result) => result.state === "open").sort((a, b) => a.port - b.port);
    ctx.shared.set("openPorts", open);
    ctx.output.ports = results.sort((a, b) => a.port - b.port);
  },
});

module.exports.TOP_PORTS = TOP_PORTS;
