/**
 * The only HTTP client scan checks may use. Every hop (including each
 * redirect) is scope-checked, resolved once and connected to the pinned
 * address; requests are throttled per host, budgeted per scan, cancellable
 * through the scan control, and optionally recorded as HAR.
 *
 * Not yet supported: HTTP/2, upstream proxies. Requests are HTTP/1.1.
 */
const http = require("http");
const https = require("https");
const zlib = require("zlib");
const { ScanAbortedError, AppError } = require("../../utils/errors");
const { parseRetryAfter } = require("./hostThrottle");

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

class RequestFailedError extends AppError {
  constructor(message, code) {
    super(message, { status: 502, code: "request_failed" });
    this.requestCode = code;
  }
}

function pinnedLookup(address, family) {
  return (_hostname, options, callback) => {
    const cb = typeof options === "function" ? options : callback;
    if (options && options.all) return cb(null, [{ address, family }]);
    return cb(null, address, family);
  };
}

function decoderFor(encoding) {
  switch (String(encoding || "").toLowerCase()) {
    case "gzip":
    case "x-gzip":
      return zlib.createGunzip();
    case "deflate":
      return zlib.createInflate();
    case "br":
      return zlib.createBrotliDecompress();
    default:
      return null;
  }
}

class CookieJar {
  constructor() {
    this.byHost = new Map();
  }

  store(host, setCookie) {
    if (!setCookie) return;
    const jar = this.byHost.get(host) || new Map();
    for (const line of Array.isArray(setCookie) ? setCookie : [setCookie]) {
      const pair = String(line).split(";")[0];
      const eq = pair.indexOf("=");
      if (eq > 0) jar.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
    }
    this.byHost.set(host, jar);
  }

  header(host) {
    const jar = this.byHost.get(host);
    if (!jar || !jar.size) return null;
    return [...jar].map(([name, value]) => `${name}=${value}`).join("; ");
  }
}

class GuardedHttpClient {
  /**
   * @param {object} options
   * @param {import('../scope/scopeGuard').ScopeGuard} options.scopeGuard
   * @param {import('./hostThrottle').HostThrottle} options.throttle
   * @param {import('./harRecorder').HarRecorder} [options.recorder]
   * @param {{checkpoint: () => Promise<void>}} [options.control]
   */
  constructor({
    scopeGuard,
    throttle,
    recorder = null,
    control = null,
    userAgent = "SecureLite-Scanner/3.0",
    defaultHeaders = {},
    timeoutMs = 10_000,
    maxBodyBytes = 2 * 1024 * 1024,
    maxRequests = 5000,
    useCookies = false,
  }) {
    this.scopeGuard = scopeGuard;
    this.throttle = throttle;
    this.recorder = recorder;
    this.control = control;
    this.userAgent = userAgent;
    this.defaultHeaders = defaultHeaders;
    this.timeoutMs = timeoutMs;
    this.maxBodyBytes = maxBodyBytes;
    this.maxRequests = maxRequests;
    this.cookieJar = useCookies ? new CookieJar() : null;
    this.requestCount = 0;
  }

  /**
   * @returns {Promise<{status:number, headers:object, body:string, bodyBytes:number, truncated:boolean,
   *   url:string, finalUrl:string, redirects:string[], timings:{ttfbMs:number,totalMs:number}, remoteAddress:string}>}
   */
  async request({ method = "GET", url, headers = {}, body, maxRedirects = 5, timeoutMs, purpose = "" }) {
    let current = new URL(url);
    let currentMethod = method.toUpperCase();
    let currentBody = body;
    const redirects = [];

    for (let hop = 0; ; hop += 1) {
      if (this.control) await this.control.checkpoint();
      this.requestCount += 1;
      if (this.requestCount > this.maxRequests) {
        throw new ScanAbortedError(`request budget of ${this.maxRequests} exhausted`);
      }

      // Re-validated on every hop: a redirect to an out-of-scope or blocked host is refused here.
      const pinned = await this.scopeGuard.pinUrl(current);
      const response = await this.sendThrottled({
        url: current,
        method: currentMethod,
        headers,
        body: currentBody,
        pinned,
        timeoutMs: timeoutMs || this.timeoutMs,
        purpose,
      });

      const location = response.headers.location;
      if (REDIRECT_STATUSES.has(response.status) && location && hop < maxRedirects) {
        redirects.push(current.href);
        current = new URL(location, current);
        if (response.status === 303 || ((response.status === 301 || response.status === 302) && currentMethod === "POST")) {
          currentMethod = "GET";
          currentBody = undefined;
        }
        continue;
      }

      return { ...response, url: String(url), finalUrl: current.href, redirects };
    }
  }

  async sendThrottled({ url, method, headers, body, pinned, timeoutMs, purpose }) {
    const host = pinned.host;
    await this.throttle.acquire(host);

    const requestHeaders = {
      "user-agent": this.userAgent,
      accept: "*/*",
      "accept-encoding": "gzip, deflate, br",
      ...lowerKeys(this.defaultHeaders),
      ...lowerKeys(headers),
    };
    const cookie = this.cookieJar?.header(host);
    if (cookie && !requestHeaders.cookie) requestHeaders.cookie = cookie;
    if (body !== undefined && requestHeaders["content-length"] === undefined) {
      requestHeaders["content-length"] = String(Buffer.byteLength(body));
    }

    const startedAt = Date.now();
    let response;
    try {
      response = await this.send({ url, method, headers: requestHeaders, body, pinned, timeoutMs });
    } catch (error) {
      this.throttle.release(host, { error: true });
      this.recorder?.record({ startedAt, method, url: url.href, requestHeaders, requestBody: body, error, serverIp: pinned.address, purpose });
      throw error;
    }

    this.throttle.release(host, {
      status: response.status,
      retryAfterMs: parseRetryAfter(response.headers["retry-after"]),
    });
    this.cookieJar?.store(host, response.headers["set-cookie"]);
    this.recorder?.record({ startedAt, method, url: url.href, requestHeaders, requestBody: body, response, serverIp: pinned.address, purpose });
    return response;
  }

  send({ url, method, headers, body, pinned, timeoutMs }) {
    const transport = url.protocol === "https:" ? https : http;
    const startedAt = process.hrtime.bigint();
    const elapsedMs = () => Number((process.hrtime.bigint() - startedAt) / 1_000_000n);

    return new Promise((resolve, reject) => {
      let settled = false;
      const fail = (error) => {
        if (settled) return;
        settled = true;
        reject(error instanceof AppError ? error : new RequestFailedError(`${method} ${url.href} failed: ${error.code || error.message}`, error.code));
      };

      const req = transport.request(
        {
          protocol: url.protocol,
          hostname: url.hostname.replace(/^\[|\]$/g, ""),
          port: url.port || undefined,
          path: `${url.pathname}${url.search}`,
          method,
          headers,
          agent: false,
          lookup: pinnedLookup(pinned.address, pinned.family),
          // Certificates are assessed by the TLS checks; the client must still reach misconfigured hosts.
          rejectUnauthorized: false,
          servername: pinned.host.includes(":") ? undefined : pinned.host,
        },
        (res) => {
          const ttfbMs = elapsedMs();
          const decoder = decoderFor(res.headers["content-encoding"]);
          const stream = decoder ? res.pipe(decoder) : res;
          const chunks = [];
          let size = 0;
          let truncated = false;

          stream.on("data", (chunk) => {
            if (truncated) return;
            size += chunk.length;
            if (size > this.maxBodyBytes) {
              truncated = true;
              chunks.push(chunk.subarray(0, chunk.length - (size - this.maxBodyBytes)));
              res.destroy();
              finish();
              return;
            }
            chunks.push(chunk);
          });

          const finish = () => {
            if (settled) return;
            settled = true;
            const buffer = Buffer.concat(chunks);
            resolve({
              status: res.statusCode || 0,
              headers: res.headers,
              body: buffer.toString("utf8"),
              bodyBytes: buffer.length,
              truncated,
              timings: { ttfbMs, totalMs: elapsedMs() },
              remoteAddress: pinned.address,
            });
          };

          stream.on("end", finish);
          stream.on("error", (error) => (chunks.length ? finish() : fail(error)));
        },
      );

      req.setTimeout(timeoutMs, () => {
        const error = new RequestFailedError(`${method} ${url.href} timed out after ${timeoutMs}ms`, "ETIMEDOUT");
        req.destroy(error);
        fail(error);
      });
      req.on("error", fail);
      if (body !== undefined) req.write(body);
      req.end();
    });
  }
}

function lowerKeys(headers = {}) {
  const output = {};
  for (const [key, value] of Object.entries(headers)) {
    if (value !== undefined && value !== null) output[key.toLowerCase()] = value;
  }
  return output;
}

module.exports = { GuardedHttpClient, RequestFailedError, CookieJar };
