import { useCallback, useEffect, useState } from 'react';
import Icon from '../../../components/ui/Icon';
import { request } from '../../../lib/api';
import { formatDateTime } from '../../../lib/format';

function describe(action) {
  const [area, ...rest] = action.split('.');
  const text = `${area}: ${rest.join(' ')}`.replace(/_/g, ' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function summarize(details = {}) {
  return Object.entries(details)
    .filter(([, value]) => value !== '' && value !== null && typeof value !== 'object')
    .map(([key, value]) => `${key}: ${String(value).slice(0, 60)}`)
    .join(', ');
}

export default function ActivityPanel() {
  const [state, setState] = useState({ events: [], loading: true, error: null });
  const [integrity, setIntegrity] = useState(null);
  const [checking, setChecking] = useState(false);

  const load = useCallback(() => request('/audit?limit=200')
    .then((res) => setState({ events: res.data || [], loading: false, error: null }))
    .catch((e) => setState({ events: [], loading: false, error: e.message })), []);

  useEffect(() => { load(); }, [load]);

  const verify = async () => {
    setChecking(true);
    try {
      const { data } = await request('/audit/verify');
      setIntegrity(data.valid
        ? { ok: true, text: `Intact: all ${data.checked} entries match.` }
        : { ok: false, text: `Broken at entry ${data.brokenAt} (${data.reason}). Treat the log as tampered with and investigate.` });
    } catch (e) {
      setIntegrity({ ok: false, text: `Couldn’t check the log: ${e.message}` });
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="space-y-4">
      <header className="flex items-start gap-3 flex-wrap">
        <div className="flex-1 min-w-[16rem]">
          <h1 className="text-3xl font-extrabold gradient-text w-fit">Activity</h1>
          <p className="text-muted">Every scan, export and decision, newest first. Entries can’t be edited or deleted.</p>
        </div>
        <button type="button" className="btn btn-secondary" onClick={load}><Icon name="retry" />Refresh</button>
        <button type="button" className="btn btn-primary" onClick={verify} disabled={checking}>{checking ? 'Checking…' : 'Check log integrity'}</button>
      </header>

      {integrity && (
        <p role="status" className={`enter flex items-center gap-2 rounded-2xl border p-3 font-semibold ${integrity.ok ? 'border-ok/60 bg-ok/10' : 'border-critical/60 bg-critical/10'}`}>
          <Icon name={integrity.ok ? 'check' : 'alert'} className={`w-5 h-5 ${integrity.ok ? 'text-ok' : 'text-critical'}`} />
          {integrity.text}
        </p>
      )}

      <div className="panel p-4 sm:p-6">
        {state.loading && <div className="skeleton h-40" />}
        {state.error && <p className="text-critical">{state.error}</p>}
        {!state.loading && !state.error && !state.events.length && <p className="text-muted">Nothing has happened yet.</p>}
        {state.events.length > 0 && (
          <ol className="stagger relative ml-2 space-y-5 before:absolute before:left-0 before:top-2 before:bottom-2 before:w-px before:bg-gradient-to-b before:from-accent before:to-accent2">
            {state.events.map((event) => (
              <li key={event.seq} className="relative pl-7">
                <span className={`absolute left-0 top-1.5 -translate-x-1/2 w-3 h-3 rounded-full ring-4 ring-surface ${event.actor === 'worker' ? 'bg-accent2' : 'bg-accent'}`} aria-hidden="true" />
                <div className="flex items-baseline gap-x-3 flex-wrap">
                  <span className="font-semibold">
                    {event.scanId ? <a className="link" href={`#/scans/${event.scanId}`}>{describe(event.action)}</a> : describe(event.action)}
                  </span>
                  <span className="text-xs text-muted">by {event.actor}</span>
                  <time className="text-xs text-muted sm:ml-auto" dateTime={event.at}>{formatDateTime(event.at)}</time>
                </div>
                <p className="text-muted text-xs break-words">{summarize(event.details)}</p>
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}
