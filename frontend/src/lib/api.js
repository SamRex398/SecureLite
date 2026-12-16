// The API is protected by a shared key. A key in a browser bundle is readable by anyone who can
// load this frontend, so serve the frontend only on the VPN / IP-allowlisted network.
export const BASE = import.meta.env.VITE_API_BASE_URL || "http://localhost:5000";
const API_KEY = import.meta.env.VITE_API_KEY || "";

export function apiHeaders(extra = {}) {
  return { ...(API_KEY ? { "X-API-Key": API_KEY } : {}), ...extra };
}

/** /health is public and answers 503 with a useful body, so it is read without the usual error handling. */
export async function fetchHealth() {
  const res = await fetch(`${BASE}/health`);
  return res.json();
}

export async function request(path, options = {}) {
  const headers = apiHeaders(options.body ? { "Content-Type": "application/json" } : {});
  const res = await fetch(BASE + path, { ...options, headers: { ...headers, ...(options.headers || {}) } });
  return parseResponse(res);
}

async function parseResponse(res) {
  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    const err = new Error(`Server returned non-JSON (${res.status})`);
    err.status = res.status;
    throw err;
  }

  if (!res.ok) {
    const detail = Array.isArray(data?.details) && data.details.length
      ? `: ${data.details.map((d) => (d.path ? `${d.path} ${d.message}` : d.message)).join("; ")}`
      : "";
    const err = new Error((data?.message || `HTTP ${res.status}`) + detail);
    err.status = res.status;
    err.code = data?.code;
    throw err;
  }

  return data;
}

/** Fetches a protected file (the key cannot ride on a plain link) and returns a Blob. */
export async function fetchBlob(path, options = {}) {
  const res = await fetch(BASE + path, { ...options, headers: apiHeaders(options.headers || {}) });
  if (!res.ok) {
    let message = `HTTP ${res.status}`;
    try {
      message = (await res.json()).message || message;
    } catch {
      // Non-JSON error body: the status code is the best description available.
    }
    throw new Error(message);
  }
  return res.blob();
}

export function saveBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Streams server-sent events over fetch (EventSource cannot send the API key header).
 * Returns an abort function.
 */
export function streamEvents(path, onEvent, onError) {
  const controller = new AbortController();
  (async () => {
    const res = await fetch(BASE + path, { headers: apiHeaders({ Accept: "text/event-stream" }), signal: controller.signal });
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = "";
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += value;
      let split;
      while ((split = buffer.indexOf("\n\n")) !== -1) {
        const block = buffer.slice(0, split);
        buffer = buffer.slice(split + 2);
        const event = /^event: (.*)$/m.exec(block)?.[1];
        const data = /^data: (.*)$/m.exec(block)?.[1];
        if (event && data) onEvent(event, JSON.parse(data));
      }
    }
  })().catch((err) => {
    if (err.name !== "AbortError") onError(err);
  });
  return () => controller.abort();
}
