/**
 * Raw TCP/TLS access for network checks, behind the same scope guard,
 * throttle and scan control as the HTTP client. Connections always go to the
 * pinned address so DNS cannot redirect them mid-scan.
 */
const net = require("net");
const tls = require("tls");

const EMPTY_TLS = Object.freeze({
  present: false,
  subject: "",
  issuer: "",
  subjectAltNames: [],
  validFrom: null,
  validTo: null,
  daysRemaining: null,
  selfSigned: false,
  trusted: false,
  trustError: "",
  hostnameMatches: false,
  protocol: "",
  cipher: "",
  keyBits: null,
  keyType: "",
});

function firstValue(field) {
  if (!field) return "";
  if (typeof field === "string") return field;
  return String(field.CN || Object.values(field)[0] || "");
}

function summariseCertificate(socket, host) {
  const cert = socket.getPeerCertificate(true);
  if (!cert || !Object.keys(cert).length) return { ...EMPTY_TLS };

  const validTo = cert.valid_to ? new Date(cert.valid_to) : null;
  const validFrom = cert.valid_from ? new Date(cert.valid_from) : null;
  const daysRemaining = validTo && !Number.isNaN(validTo.getTime())
    ? Math.floor((validTo.getTime() - Date.now()) / 86_400_000)
    : null;
  const subject = firstValue(cert.subject);
  const issuer = firstValue(cert.issuer);
  const isIp = Boolean(net.isIP(host));
  const identityError = isIp ? null : tls.checkServerIdentity(host, cert);

  return {
    present: true,
    subject,
    issuer,
    subjectAltNames: String(cert.subjectaltname || "").split(",").map((name) => name.trim()).filter(Boolean),
    validFrom,
    validTo,
    daysRemaining,
    // A self-issued leaf: subject and issuer are the same entity and nothing chains above it.
    selfSigned: Boolean(cert.issuerCertificate && cert.issuerCertificate.fingerprint256 === cert.fingerprint256),
    trusted: socket.authorized === true,
    trustError: socket.authorizationError ? String(socket.authorizationError) : "",
    hostnameMatches: isIp ? false : !identityError,
    protocol: socket.getProtocol() || "",
    cipher: socket.getCipher()?.name || "",
    keyBits: cert.bits || null,
    keyType: cert.modulus ? "RSA" : cert.asn1Curve || cert.nistCurve ? "EC" : "",
  };
}

class GuardedNet {
  constructor({ scopeGuard, throttle, control = null, timeoutMs = 3000 }) {
    this.scopeGuard = scopeGuard;
    this.throttle = throttle;
    this.control = control;
    this.timeoutMs = timeoutMs;
  }

  async prepare(host) {
    if (this.control) await this.control.checkpoint();
    const pinned = await this.scopeGuard.pinHost(host);
    await this.throttle.acquire(pinned.host);
    return pinned;
  }

  /** @returns {Promise<"open"|"closed"|"filtered">} */
  async probeTcp(host, port) {
    const pinned = await this.prepare(host);
    try {
      return await new Promise((resolve) => {
        const socket = net.connect({ host: pinned.address, port, family: pinned.family });
        const done = (state) => {
          socket.destroy();
          resolve(state);
        };
        socket.setTimeout(this.timeoutMs, () => done("filtered"));
        socket.once("connect", () => done("open"));
        socket.once("error", (error) => done(error.code === "ECONNREFUSED" ? "closed" : "filtered"));
      });
    } finally {
      // Closed/filtered ports are normal results, not signs of a struggling target.
      this.throttle.release(pinned.host, {});
    }
  }

  /** Reads whatever the service volunteers (or answers to `probe`) within the timeout. */
  async grabBanner(host, port, { probe = "\r\n", useTls = false } = {}) {
    const pinned = await this.prepare(host);
    try {
      return await new Promise((resolve) => {
        const options = { host: pinned.address, port, family: pinned.family };
        const socket = useTls
          ? tls.connect({ ...options, servername: net.isIP(pinned.host) ? undefined : pinned.host, rejectUnauthorized: false })
          : net.connect(options);
        let data = "";
        const done = () => {
          socket.destroy();
          resolve(data.replace(/\s+/g, " ").trim().slice(0, 512));
        };
        socket.setTimeout(this.timeoutMs, done);
        socket.once(useTls ? "secureConnect" : "connect", () => {
          if (probe) socket.write(probe);
        });
        socket.on("data", (chunk) => {
          data += chunk.toString("latin1");
          if (data.length > 512) done();
        });
        socket.once("end", done);
        socket.once("error", done);
      });
    } finally {
      this.throttle.release(pinned.host, {});
    }
  }

  /** Full handshake with the default (modern) client settings; returns certificate details. */
  async inspectTls(host, port = 443) {
    return this.tlsHandshake(host, port, {});
  }

  /** True when the server completes a handshake restricted to `version` (e.g. "TLSv1"). */
  async supportsTlsVersion(host, port, version) {
    const result = await this.tlsHandshake(host, port, {
      minVersion: version,
      maxVersion: version,
      // Legacy protocols need the lowest OpenSSL security level to even be offered.
      ciphers: "DEFAULT@SECLEVEL=0",
    });
    return result.present && result.protocol === version;
  }

  async tlsHandshake(host, port, extra) {
    const pinned = await this.prepare(host);
    try {
      return await new Promise((resolve) => {
        const socket = tls.connect({
          host: pinned.address,
          port,
          family: pinned.family,
          servername: net.isIP(pinned.host) ? undefined : pinned.host,
          rejectUnauthorized: false,
          ...extra,
        });
        socket.setTimeout(this.timeoutMs, () => {
          socket.destroy();
          resolve({ ...EMPTY_TLS });
        });
        socket.once("secureConnect", () => {
          const summary = summariseCertificate(socket, pinned.host);
          socket.end();
          resolve(summary);
        });
        // A refused handshake is a result (e.g. "TLSv1 not supported"), not an error.
        socket.once("error", () => resolve({ ...EMPTY_TLS }));
      });
    } finally {
      this.throttle.release(pinned.host, {});
    }
  }
}

module.exports = { GuardedNet, EMPTY_TLS };
