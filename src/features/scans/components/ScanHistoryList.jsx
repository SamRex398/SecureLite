import { useState } from 'react';
import Icon from '../../../components/ui/Icon';
import { useIndicator } from '../../../lib/motion';
import { RISK_BG, RISK_TEXT, SCAN_STATUS, TERMINAL, scanId, timeAgo } from '../../../lib/format';

const FILTERS = [
  { key: 'all', label: 'All', match: () => true },
  { key: 'active', label: 'Active', match: (s) => !TERMINAL.has(s.status) },
  { key: 'done', label: 'Complete', match: (s) => s.status === 'done' },
  { key: 'stopped', label: 'Stopped', match: (s) => s.status === 'failed' || s.status === 'cancelled' },
];

function Row({ item, selected }) {
  const status = SCAN_STATUS[item.status] || SCAN_STATUS.queued;
  const risk = item.report?.riskBand;
  // A finished scan is coloured by what it found, not by the fact that it finished.
  const dot = item.status === 'done' && risk ? RISK_BG[risk] : status.dot;
  return (
    <li>
      <a
        href={`#/scans/${scanId(item)}`}
        aria-current={selected ? 'true' : undefined}
        className="list-row"
      >
        <span className="block font-mono text-xs font-semibold truncate">{item.normalizedTarget || item.target}</span>
        <span className="flex items-center gap-2 mt-1 text-xs">
          <span className={`w-2 h-2 rounded-full ${dot}`} aria-hidden="true" />
          {item.status === 'done' && risk
            ? <span className={`font-bold ${RISK_TEXT[risk]}`}>{risk === 'None' ? 'No risk found' : `${risk} risk`}</span>
            : <span className={`font-semibold ${status.text}`}>{status.label}{item.status === 'running' ? ` ${item.progress?.percent || 0}%` : ''}</span>}
          <span className="ml-auto text-muted">{timeAgo(item.createdAt)}</span>
        </span>
      </a>
    </li>
  );
}

export default function ScanHistoryList({ items, loading, error, selectedId, onRetry }) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const { containerRef, indicatorRef } = useIndicator(filter);
  const match = FILTERS.find((f) => f.key === filter).match;
  const needle = query.trim().toLowerCase();
  const shown = items.filter((s) => match(s) && `${s.normalizedTarget} ${s.target}`.toLowerCase().includes(needle));

  return (
    <nav className="panel overflow-hidden flex flex-col wide:max-h-[calc(100vh-11rem)]" aria-label="Scans">
      <div className="p-3 border-b border-line space-y-2">
        <label className="relative block">
          <span className="sr-only">Search scans by target</span>
          <Icon name="search" className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input type="search" className="field !pl-9" placeholder="Search targets" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
        <div ref={containerRef} className="relative flex gap-1" role="group" aria-label="Filter by status">
          <span ref={indicatorRef} className="indicator top-0 bottom-0 rounded-lg bg-accent" aria-hidden="true" />
          {FILTERS.map((f) => (
            <button
              key={f.key}
              type="button"
              aria-pressed={filter === f.key}
              data-active={filter === f.key}
              onClick={() => setFilter(f.key)}
              className={`relative flex-1 rounded-lg text-xs font-semibold min-h-[2rem] transition-colors ${filter === f.key ? 'text-accent-ink' : 'text-muted hover:text-ink'}`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {loading && <div className="p-3 space-y-2" aria-label="Loading scans">{[0, 1, 2, 3].map((i) => <div key={i} className="skeleton h-12" />)}</div>}

      {error && !loading && (
        <div className="p-4">
          <p className="text-critical mb-3">{error}</p>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onRetry}><Icon name="retry" />Try again</button>
        </div>
      )}

      {!loading && !error && shown.length === 0 && (
        <p className="p-4 text-muted">{items.length ? 'No scans match.' : 'No scans yet. Your first one will appear here.'}</p>
      )}

      <ul className="stagger overflow-y-auto overflow-x-hidden divide-y divide-line max-h-80 wide:max-h-none">
        {shown.map((item) => <Row key={scanId(item)} item={item} selected={selectedId === scanId(item)} />)}
      </ul>
    </nav>
  );
}
