const test = require("node:test");
const assert = require("node:assert/strict");
const zlib = require("zlib");
const { listen } = require("./helpers/labServers");
const { buildStack, fakeResolver } = require("./helpers/stack");
const { HostThrottle } = require("../services/http/hostThrottle");
const { ScopeViolationError, ScanAbortedError, TargetDegradedError } = require("../utils/errors");

async function withServer(handler, fn) {
  const lab = await listen(handler);
  try {
    await fn(lab.port);
  } finally {
    await lab.close();
  }
}

test("connects to the pinned address while sending the original Host header", async () => {
  await withServer((req, res) => res.end(`host=${req.headers.host}`), async (port) => {
    const { http } = buildStack({ include: ["app.lab.test"], resolve: fakeResolver({ "app.lab.test": "127.0.0.1" }) });
    const response = await http.request({ url: `http://app.lab.test:${port}/` });
    assert.equal(response.body, `host=app.lab.test:${port}`);
    assert.equal(response.remoteAddress, "127.0.0.1");
  });
});

test("redirects are re-validated per hop: out-of-scope and metadata targets are refused", async () => {
  await withServer((req, res) => {
    const to = req.url === "/meta" ? "http://169.254.169.254/latest/" : "http://evil.example/";
    res.writeHead(302, { Location: to });
    res.end();
  }, async (port) => {
    const { http } = buildStack({ include: ["127.0.0.1/32"] });
    await assert.rejects(http.request({ url: `http://127.0.0.1:${port}/out` }), ScopeViolationError);
    await assert.rejects(http.request({ url: `http://127.0.0.1:${port}/meta` }), /permanently blocked/);
  });
});

test("in-scope redirects are followed and recorded", async () => {
  await withServer((req, res) => {
    if (req.url === "/start") {
      res.writeHead(301, { Location: "/end" });
      return res.end();
    }
    return res.end("done");
  }, async (port) => {
    const { http, recorder } = buildStack({ include: ["127.0.0.1/32"] });
    const response = await http.request({ url: `http://127.0.0.1:${port}/start` });
    assert.equal(response.body, "done");
    assert.equal(response.redirects.length, 1);
    assert.equal(recorder.toHar().log.entries.length, 2);
  });
});

test("gzip bodies are decoded and oversized bodies truncated", async () => {
  await withServer((req, res) => {
    if (req.url === "/gz") {
      res.writeHead(200, { "Content-Encoding": "gzip" });
      return res.end(zlib.gzipSync("compressed hello"));
    }
    return res.end("x".repeat(10_000));
  }, async (port) => {
    const { http } = buildStack({ include: ["127.0.0.1/32"] });
    assert.equal((await http.request({ url: `http://127.0.0.1:${port}/gz` })).body, "compressed hello");
    http.maxBodyBytes = 100;
    const big = await http.request({ url: `http://127.0.0.1:${port}/big` });
    assert.equal(big.truncated, true);
    assert.equal(big.bodyBytes, 100);
  });
});

test("the per-scan request budget aborts the scan", async () => {
  await withServer((req, res) => res.end("ok"), async (port) => {
    const { http } = buildStack({ include: ["127.0.0.1/32"], maxRequests: 2 });
    await http.request({ url: `http://127.0.0.1:${port}/` });
    await http.request({ url: `http://127.0.0.1:${port}/` });
    await assert.rejects(http.request({ url: `http://127.0.0.1:${port}/` }), ScanAbortedError);
  });
});

test("the control checkpoint can stop requests", async () => {
  const control = { checkpoint: async () => { throw new ScanAbortedError("cancelled by operator"); } };
  const { http } = buildStack({ include: ["127.0.0.1/32"], control });
  await assert.rejects(http.request({ url: "http://127.0.0.1:9/" }), /cancelled by operator/);
});

test("HAR capture masks secrets in headers and bodies", async () => {
  await withServer((req, res) => {
    res.writeHead(200, { "Set-Cookie": "session=supersecretvalue" });
    res.end("api_key=AKIAABCDEFGHIJKLMNOP");
  }, async (port) => {
    const { http, recorder } = buildStack({ include: ["127.0.0.1/32"] });
    await http.request({ url: `http://127.0.0.1:${port}/`, headers: { Authorization: "Bearer topsecrettoken123" } });
    const text = JSON.stringify(recorder.toHar());
    assert.ok(!text.includes("topsecrettoken123"));
    assert.ok(!text.includes("supersecretvalue"));
    assert.ok(!text.includes("AKIAABCDEFGHIJKLMNOP"));
  });
});

test("throttle backs off on 429 and trips after repeated failures", async () => {
  const waits = [];
  const throttle = new HostThrottle({ requestsPerSecond: 10, degradeAfterFailures: 3, wait: async (ms) => waits.push(ms), now: () => 0 });
  for (let i = 0; i < 3; i += 1) {
    await throttle.acquire("h");
    throttle.release("h", { status: 429, retryAfterMs: 2000 });
  }
  assert.ok(waits.some((ms) => ms >= 2000), "honours Retry-After");
  await assert.rejects(throttle.acquire("h"), TargetDegradedError);

  const healthy = new HostThrottle({ degradeAfterFailures: 3, wait: async () => {} });
  for (let i = 0; i < 10; i += 1) {
    await healthy.acquire("h");
    healthy.release("h", { status: 500 }); // application errors are not degradation
  }
  assert.equal(healthy.isDegraded("h"), false);
});

test("throttle caps per-host concurrency", async () => {
  const throttle = new HostThrottle({ requestsPerSecond: 1000, maxConcurrencyPerHost: 2, wait: async () => {} });
  let active = 0;
  let peak = 0;
  await Promise.all(
    Array.from({ length: 8 }, async () => {
      await throttle.acquire("h");
      active += 1;
      peak = Math.max(peak, active);
      await new Promise((resolve) => setTimeout(resolve, 5));
      active -= 1;
      throttle.release("h", { status: 200 });
    }),
  );
  assert.equal(peak, 2);
});
