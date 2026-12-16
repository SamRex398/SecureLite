import { useState, useEffect, useCallback, useRef } from 'react';
import { request, streamEvents, fetchHealth, BASE, apiHeaders } from '../../lib/api';
import { TERMINAL } from '../../lib/format';

// ── Health (re-checked so banners clear themselves) ───────────────────────────
export function useHealth() {
  const [health, setHealth] = useState({ state: 'checking' });

  useEffect(() => {
    let active = true;
    let timer;
    const check = async () => {
      let next;
      try {
        const r = await fetchHealth();
        const up = r.database !== 'down' && r.queue !== 'down';
        next = { state: up ? 'ok' : 'degraded', database: r.database, queue: r.queue };
      } catch {
        next = { state: 'offline' };
      }
      if (!active) return;
      setHealth(next);
      timer = setTimeout(check, next.state === 'ok' ? 30_000 : 8000);
    };
    check();
    return () => { active = false; clearTimeout(timer); };
  }, []);

  return health;
}

// ── Emergency stop ────────────────────────────────────────────────────────────
export function useKillSwitch() {
  const [data, setData] = useState({ engaged: false });

  useEffect(() => {
    let active = true;
    const load = () => request('/control/kill-switch')
      .then((r) => { if (active) setData(r.data); })
      .catch(() => {}); // The health banner already reports an unreachable API.
    load();
    const timer = setInterval(load, 30_000);
    return () => { active = false; clearInterval(timer); };
  }, []);

  const set = useCallback(async (engaged, reason) => {
    const r = await request('/control/kill-switch', { method: 'POST', body: JSON.stringify({ engaged, reason }) });
    setData(r.data);
  }, []);

  return { data, set };
}

// ── Check names, so results read as words instead of ids ──────────────────────
export function useChecks() {
  const [byId, setById] = useState({});
  useEffect(() => {
    request('/checks')
      .then((r) => setById(Object.fromEntries((r.data || []).map((c) => [c.id, c]))))
      .catch(() => {}); // Ids are shown as a fallback.
  }, []);
  return byId;
}

// ── Engagements ───────────────────────────────────────────────────────────────
export function useEngagements() {
  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const refetch = useCallback(() => request('/engagements')
    .then((res) => { setData(res.data || []); setError(null); })
    .catch((e) => setError({ message: e.message || 'Couldn’t load engagements', status: e.status }))
    .finally(() => setLoading(false)), []);

  useEffect(() => { refetch(); }, [refetch]);

  const create = useCallback(async (body) => {
    const res = await request('/engagements', { method: 'POST', body: JSON.stringify(body) });
    await refetch();
    return res.data;
  }, [refetch]);

  const uploadAuthorization = useCallback(async (id, file) => {
    const res = await fetch(`${BASE}/engagements/${id}/authorization`, {
      method: 'POST',
      // Header values must be plain ASCII, or fetch refuses to send the request.
      headers: apiHeaders({ 'Content-Type': 'application/pdf', 'X-File-Name': file.name.replace(/[^\x20-\x7E]/g, '_') }),
      body: file,
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.message || `HTTP ${res.status}`);
    await refetch();
    return json.data;
  }, [refetch]);

  const close = useCallback(async (id) => {
    await request(`/engagements/${id}/close`, { method: 'POST' });
    await refetch();
  }, [refetch]);

  return { data, loading, error, refetch, create, uploadAuthorization, close };
}

// ── History ───────────────────────────────────────────────────────────────────
export function useScanHistory(limit = 50) {
  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const refetch = useCallback(() => request(`/scan/history?limit=${limit}`)
    .then((res) => { setData(res.data || []); setError(null); })
    .catch((e) => setError(e.message || 'Couldn’t load scans'))
    .finally(() => setLoading(false)), [limit]);

  useEffect(() => { refetch(); }, [refetch]);

  // Keep the list current while something is still working.
  const busy = data.some((s) => !TERMINAL.has(s.status));
  useEffect(() => {
    if (!busy) return undefined;
    const timer = setInterval(refetch, 5000);
    return () => clearInterval(timer);
  }, [busy, refetch]);

  return { data, loading, error, refetch };
}

// ── Scan detail with live progress (SSE, polling fallback) ────────────────────
/**
 * Scans saved by the earlier backend have findings without a fingerprint. The UI needs one per finding
 * to tell them apart, so stand one in (it is never sent back to the API).
 */
function withFingerprints(scan) {
  if (!scan?.findings) return scan;
  return { ...scan, findings: scan.findings.map((f, i) => (f.fingerprint ? f : { ...f, fingerprint: f._id || `finding-${i}` })) };
}

export function useScan(id) {
  const [state, setState] = useState({ id: null, data: null, error: null });
  const timerRef = useRef(null);

  const fetchScan = useCallback(async (scanId) => {
    try {
      const res = await request(`/scan/${scanId}`);
      const data = withFingerprints(res.data);
      setState({ id: scanId, data, error: null });
      return data;
    } catch (e) {
      setState((prev) => ({ id: scanId, data: prev.id === scanId ? prev.data : null, error: e.message || 'Couldn’t load this scan' }));
      return null;
    }
  }, []);

  useEffect(() => {
    if (!id) return undefined;
    let stop = () => {};
    let cancelled = false;

    const poll = async () => {
      const scan = await fetchScan(id);
      if (cancelled || !scan || TERMINAL.has(scan.status)) return;
      timerRef.current = setTimeout(poll, 4000);
    };

    fetchScan(id).then((scan) => {
      if (cancelled || !scan || TERMINAL.has(scan.status)) return;
      stop = streamEvents(
        `/scan/${id}/events`,
        (event, payload) => {
          if (event === 'progress') {
            setState((prev) => (prev.id === id && prev.data
              ? { ...prev, data: { ...prev.data, status: payload.status, progress: payload.progress, requestCount: payload.requestCount, control: { state: payload.control } } }
              : prev));
          }
          if (event === 'end') fetchScan(id);
        },
        () => poll(),
      );
    });

    return () => {
      cancelled = true;
      stop();
      clearTimeout(timerRef.current);
    };
  }, [id, fetchScan]);

  // Never show the previous scan under the newly selected one while it loads.
  const current = state.id === id;
  return {
    data: current ? state.data : null,
    error: current ? state.error : null,
    loading: Boolean(id) && !current,
    refresh: () => fetchScan(id),
  };
}

// ── Actions ───────────────────────────────────────────────────────────────────
const post = (path, body = {}) => request(path, { method: 'POST', body: JSON.stringify(body) });

export async function createScan({ engagementId, target, intensity, captureHar }) {
  const res = await post('/scan', { engagementId, target, intensity, ...(captureHar ? { captureHar: true } : {}) });
  return res.data;
}

export const controlScan = (scanId, action) => post(`/scan/${scanId}/${action}`);

export async function retestScan(scanId) {
  // This route takes no body.
  const res = await request(`/scan/${scanId}/retest`, { method: 'POST' });
  return res.data;
}

export const triageFinding = (findingId, body) => request(`/findings/${findingId}/triage`, { method: 'PATCH', body: JSON.stringify(body) });

export async function createShareLink(scanId, body) {
  const res = await post(`/scan/${scanId}/share`, body);
  return res.data;
}
