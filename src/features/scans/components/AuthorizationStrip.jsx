import { useEffect, useState } from 'react';
import Icon from '../../../components/ui/Icon';
import { formatDateTime, plural, INTENSITY } from '../../../lib/format';

// eslint-disable-next-line react-refresh/only-export-components
export function useNow(intervalMs = 60_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);
  return now;
}

function remaining(ms) {
  const hours = Math.floor(ms / 3_600_000);
  if (hours >= 48) return `${Math.floor(hours / 24)} days left`;
  if (hours >= 1) return `${plural(hours, 'hour')} left`;
  return `${plural(Math.max(1, Math.floor(ms / 60_000)), 'minute')} left`;
}

/** The testing window drawn to scale, with a marker for the present moment. */
export function WindowGauge({ window: range, now }) {
  const start = new Date(range.start).getTime();
  const end = new Date(range.end).getTime();
  const share = Math.min(1, Math.max(0, (now - start) / (end - start)));
  const open = now >= start && now <= end;
  const status = now < start ? 'Opens later' : now > end ? 'Window closed' : remaining(end - now);

  return (
    <div>
      <div className="flex justify-between gap-3 mb-1.5">
        <span className="font-semibold">Testing window</span>
        <span className={`font-semibold ${open ? 'text-ok' : 'text-high'}`}>{status}</span>
      </div>
      <div className="relative h-2.5 rounded-full bg-sunken border border-line" role="img" aria-label={`Testing window from ${formatDateTime(start)} to ${formatDateTime(end)}. ${status}.`}>
        <div className={`absolute inset-y-0 left-0 rounded-full origin-left [animation:grow-x_1s_cubic-bezier(0.2,0.8,0.2,1)] ${open ? 'bg-gradient-to-r from-accent to-accent2' : 'bg-edge'}`} style={{ width: `${share * 100}%` }} />
        {open && (
          <div className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3.5 h-3.5" style={{ left: `${share * 100}%` }}>
            <span className="absolute inset-0 rounded-full bg-accent2 [animation:ping-ring_1.8s_ease-out_infinite]" />
            <span className="absolute inset-0 rounded-full bg-ink border-2 border-accent2" />
          </div>
        )}
      </div>
      <div className="flex justify-between gap-3 mt-1 text-xs text-muted">
        <span>{formatDateTime(start)}</span>
        <span className="text-right">{formatDateTime(end)}</span>
      </div>
    </div>
  );
}

function Gate({ ok, children }) {
  return (
    <li className="flex items-center gap-2">
      <Icon name={ok ? 'check' : 'cross'} className={`w-4 h-4 ${ok ? 'text-ok' : 'text-critical'}`} />
      <span>{children}</span>
    </li>
  );
}

function ScopeList({ title, entries }) {
  return (
    <div>
      <div className="font-semibold mb-1">{title}</div>
      <ul className="flex flex-wrap gap-1.5 stagger">
        {entries.map((entry) => <li key={entry} className="font-mono text-xs bg-sunken/80 border border-line rounded-lg px-2.5 py-1 break-all">{entry}</li>)}
      </ul>
    </div>
  );
}

/** Everything that permits (or forbids) testing under one engagement, in one place. */
export default function AuthorizationStrip({ engagement, now }) {
  return (
    <div className="space-y-4">
      <ul className="flex flex-wrap gap-x-6 gap-y-1.5">
        <Gate ok={engagement.authorized}>{engagement.authorized ? 'Signed letter on file' : 'No signed letter'}</Gate>
        <Gate ok={engagement.status === 'active'}>{engagement.status === 'active' ? 'Engagement active' : 'Engagement closed'}</Gate>
        <li className="text-muted">Up to <strong className="text-ink">{INTENSITY[engagement.allowedIntensity]?.label.toLowerCase()}</strong> testing</li>
      </ul>
      <WindowGauge window={engagement.testingWindow} now={now} />
      <ScopeList title="In scope" entries={engagement.scope.include} />
      {engagement.scope.exclude.length > 0 && <ScopeList title="Never test" entries={engagement.scope.exclude} />}
    </div>
  );
}
