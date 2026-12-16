/**
 * Collects request/response pairs for a scan in HAR 1.2 shape. Headers and
 * bodies are masked and truncated before they are stored, because evidence is
 * shared with clients and may otherwise carry their secrets.
 */
const { maskHeaders, maskSecrets, truncate } = require("../../utils/sanitize");

const MAX_ENTRIES = 2000;
const MAX_TEXT = 4000;

function headerList(headers = {}) {
  const list = [];
  for (const [name, value] of Object.entries(maskHeaders(headers))) {
    for (const item of Array.isArray(value) ? value : [value]) list.push({ name, value: String(item) });
  }
  return list;
}

class HarRecorder {
  constructor({ enabled = false, maxEntries = MAX_ENTRIES } = {}) {
    this.enabled = enabled;
    this.maxEntries = maxEntries;
    this.entries = [];
    this.dropped = 0;
  }

  record({ startedAt, method, url, requestHeaders, requestBody, response, error, serverIp, purpose }) {
    if (!this.enabled) return;
    if (this.entries.length >= this.maxEntries) {
      this.dropped += 1;
      return;
    }
    this.entries.push({
      startedDateTime: new Date(startedAt).toISOString(),
      time: response?.timings?.totalMs ?? 0,
      _purpose: purpose || "",
      _error: error ? String(error.code || error.message) : undefined,
      serverIPAddress: serverIp || "",
      request: {
        method,
        url: maskSecrets(url),
        httpVersion: "HTTP/1.1",
        headers: headerList(requestHeaders),
        queryString: [],
        cookies: [],
        headersSize: -1,
        bodySize: requestBody ? Buffer.byteLength(requestBody) : 0,
        ...(requestBody ? { postData: { mimeType: requestHeaders["content-type"] || "", text: truncate(maskSecrets(requestBody), MAX_TEXT) } } : {}),
      },
      response: response
        ? {
            status: response.status,
            statusText: "",
            httpVersion: "HTTP/1.1",
            headers: headerList(response.headers),
            cookies: [],
            content: {
              size: response.bodyBytes,
              mimeType: String(response.headers["content-type"] || ""),
              text: truncate(maskSecrets(response.body), MAX_TEXT),
            },
            redirectURL: String(response.headers.location || ""),
            headersSize: -1,
            bodySize: response.bodyBytes,
          }
        : { status: 0, statusText: "", httpVersion: "", headers: [], cookies: [], content: { size: 0, mimeType: "" }, redirectURL: "", headersSize: -1, bodySize: -1 },
      cache: {},
      timings: { send: 0, wait: response?.timings?.ttfbMs ?? 0, receive: 0 },
    });
  }

  toHar() {
    return {
      log: {
        version: "1.2",
        creator: { name: "SecureLite", version: "3.0" },
        entries: this.entries,
        _droppedEntries: this.dropped,
      },
    };
  }
}

module.exports = { HarRecorder };
