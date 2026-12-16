const { defineCheck } = require("../framework");

const SESSION_NAME = /sess|sid|auth|token|jwt|login|remember/i;

function parseSetCookie(line) {
  const [pair, ...attributes] = String(line).split(";");
  const name = pair.split("=")[0].trim();
  const flags = new Map();
  for (const attribute of attributes) {
    const [key, value = ""] = attribute.trim().split("=");
    flags.set(key.toLowerCase(), value.toLowerCase());
  }
  return { name, flags };
}

module.exports = defineCheck({
  id: "cookie-flags",
  name: "Cookie security attributes",
  description: "Checks Secure, HttpOnly and SameSite attributes and __Host- prefix rules on cookies set by the target.",
  phase: "checks",
  intensity: "passive",
  targetKinds: ["web"],
  cwe: "CWE-614",
  owasp: "A05:2021 Security Misconfiguration",
  async run(ctx) {
    const response = await ctx.fetchBase();
    const raw = response.headers["set-cookie"];
    if (!raw) return;

    const isHttps = response.finalUrl.startsWith("https://");
    const endpoint = response.finalUrl;
    for (const line of Array.isArray(raw) ? raw : [raw]) {
      const { name, flags } = parseSetCookie(line);
      if (!name) continue;
      const sessionLike = SESSION_NAME.test(name);
      const evidence = `Set-Cookie for "${name}" with attributes: ${[...flags.keys()].join(", ") || "none"}`;
      const base = { type: "cookies", endpoint, evidence, confidence: "confirmed" };

      if (isHttps && !flags.has("secure")) {
        ctx.report({ ...base, key: `${name}:secure`, title: `Cookie "${name}" lacks the Secure attribute`,
          severity: sessionLike ? "medium" : "low", cwe: "CWE-614",
          remediation: "Set the Secure attribute so the cookie is never sent over plain HTTP." });
      }
      if (sessionLike && !flags.has("httponly")) {
        ctx.report({ ...base, key: `${name}:httponly`, title: `Session cookie "${name}" lacks HttpOnly`,
          severity: "low", cwe: "CWE-1004",
          remediation: "Set HttpOnly on session cookies so scripts cannot read them." });
      }
      if (!flags.has("samesite") || flags.get("samesite") === "none" && !flags.has("secure")) {
        ctx.report({ ...base, key: `${name}:samesite`, title: `Cookie "${name}" has no effective SameSite policy`,
          severity: sessionLike ? "low" : "info", cwe: "CWE-1275",
          remediation: "Set SameSite=Lax (or Strict) unless cross-site use is required; SameSite=None requires Secure." });
      }
      if (name.startsWith("__Host-") && (flags.has("domain") || flags.get("path") !== "/" || !flags.has("secure"))) {
        ctx.report({ ...base, key: `${name}:host-prefix`, title: `Cookie "${name}" violates __Host- prefix rules`,
          severity: "low", remediation: "__Host- cookies must be Secure, have Path=/ and no Domain attribute." });
      }
    }
  },
});
