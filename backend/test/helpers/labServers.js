/**
 * Two tiny lab targets: a deliberately vulnerable app and a hardened one.
 * Regression tests assert the exact findings for the first and the absence of
 * false positives for the second (the pattern the DVWA/Juice Shop CI follows).
 */
const http = require("http");

function escape(value) {
  return String(value).replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
}

function vulnerableHandler(req, res) {
  const url = new URL(req.url, "http://lab");
  const send = (status, body, headers = {}) => {
    res.writeHead(status, { "Content-Type": "text/html", ...headers });
    res.end(body);
  };

  switch (url.pathname) {
    case "/": {
      const next = url.searchParams.get("next");
      if (next && next !== "/") return send(302, "", { Location: next });
      const id = url.searchParams.get("id") || "";
      if ((id.match(/'/g) || []).length % 2 === 1) {
        return send(500, "<p>You have an error in your SQL syntax; check the manual that corresponds to your MySQL server version</p>");
      }
      const q = url.searchParams.get("q") || "";
      return send(200, `<html><body><h1>Results for ${q}</h1></body></html>`, {
        Server: "Apache/2.4.49 (Unix)",
        "Set-Cookie": ["sessionid=abc123; Path=/"],
      });
    }
    case "/.env":
      return send(200, "DB_PASSWORD=hunter2\nAPI_KEY=abcd1234efgh\nAPP_ENV=production\n", { "Content-Type": "text/plain" });
    case "/.git/HEAD":
      return send(200, "ref: refs/heads/main\n", { "Content-Type": "text/plain" });
    case "/uploads/":
      return send(200, "<html><head><title>Index of /uploads</title></head><body><h1>Index of /uploads</h1></body></html>");
    default:
      return send(404, "<h1>Not found</h1>");
  }
}

const HARDENED_HEADERS = {
  "Content-Security-Policy": "default-src 'self'; script-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "X-Frame-Options": "DENY",
  Server: "lab",
};

function hardenedHandler(req, res) {
  const url = new URL(req.url, "http://lab");
  if (url.pathname !== "/") {
    res.writeHead(404, { "Content-Type": "text/html", ...HARDENED_HEADERS });
    return res.end("<h1>Not found</h1>");
  }
  res.writeHead(200, {
    "Content-Type": "text/html",
    ...HARDENED_HEADERS,
    "Set-Cookie": ["sessionid=abc123; Path=/; HttpOnly; SameSite=Lax"],
  });
  return res.end(`<html><body><h1>Results for ${escape(url.searchParams.get("q") || "")}</h1></body></html>`);
}

function listen(handler) {
  return new Promise((resolve) => {
    const server = http.createServer(handler);
    server.listen(0, "127.0.0.1", () => resolve({ server, port: server.address().port, close: () => new Promise((done) => server.close(done)) }));
  });
}

module.exports = {
  startVulnerableLab: () => listen(vulnerableHandler),
  startHardenedLab: () => listen(hardenedHandler),
  listen,
};
