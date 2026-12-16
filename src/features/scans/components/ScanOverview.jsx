import CountUp from '../../../components/fx/CountUp';
import Gauge from '../../../components/fx/Gauge';
import Radar from '../../../components/fx/Radar';
import { INTENSITY, RISK_TEXT, SEVERITIES, SEVERITY, formatDateTime, formatDuration, plural } from '../../../lib/format';

const RISK_TONE = { None: 'ok', Low: 'low', Medium: 'medium', High: 'high', Critical: 'critical' };
const MAX_BLIPS = 24;

/** A threat meter per severity. Each one filters the findings list. */
function ThreatMeters({ counts, onPick }) {
  const most = Math.max(1, ...SEVERITIES.map((s) => counts[s] || 0));
  return (
    <ul className="space-y-1">
      {SEVERITIES.map((s) => {
        const count = counts[s] || 0;
        return (
          <li key={s}>
            <button
              type="button"
              onClick={() => onPick(s)}
              disabled={!count}
              className="group w-full grid grid-cols-[4.5rem_minmax(0,1fr)_1.5rem] items-center gap-3 rounded-lg px-2 min-h-[2rem] text-left enabled:hover:bg-accent/10"
            >
              <span className={`text-xs font-bold ${count ? SEVERITY[s].text : 'text-muted'}`}>{SEVERITY[s].label}</span>
              <span className="h-2.5 rounded-full bg-sunken overflow-hidden" aria-hidden="true">
                <span
                  className={`block h-full rounded-full origin-left [animation:grow-x_1.1s_cubic-bezier(0.2,0.8,0.2,1)] group-hover:brightness-125 ${SEVERITY[s].bg} ${SEVERITY[s].text}`}
                  style={{ width: `${(count / most) * 100}%`, boxShadow: '0 0 14px currentColor' }}
                />
              </span>
              <span className="font-display font-bold text-right tabular-nums">{count}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function Fact({ label, children }) {
  return (
    <div>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="font-semibold break-words">{children}</dd>
    </div>
  );
}

export default function ScanOverview({ scan, onPickSeverity, onPickFinding }) {
  const report = scan.report || {};
  const done = scan.status === 'done';
  const duration = formatDuration(report.startedAt, report.completedAt);
  const lifecycle = report.lifecycleCounts || {};
  const changes = ['new', 'regressed', 'persisting', 'fixed'].filter((k) => lifecycle[k] > 0);
  const open = (scan.findings || []).filter((f) => (f.triage || 'open') === 'open');
  const blips = [...open].sort((a, b) => SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity)).slice(0, MAX_BLIPS);
  const tone = RISK_TONE[report.riskBand] || 'accent';

  return (
    <div className="space-y-4">
      {done && (
        <div className="grid gap-4 xl:grid-cols-[minmax(0,22rem)_minmax(0,1fr)] stagger">
          <section className="panel p-5 flex flex-col justify-center" aria-label="Threat radar">
            <Radar findings={blips} onPick={onPickFinding} tone={open.length ? tone : 'ok'} />
            <p className="text-xs text-muted text-center mt-3">
              {open.length
                ? `${open.length > MAX_BLIPS ? `The ${MAX_BLIPS} worst of ${open.length} findings` : 'Each light is a finding'}. Nearer the centre is worse.`
                : 'Nothing open on the radar.'}
            </p>
          </section>

          <section className="panel p-5" aria-label="Summary">
            <div className="flex items-center gap-5 flex-wrap">
              <Gauge value={scan.score ?? 0} tone={tone} />
              <div className="flex-1 min-w-[12rem]">
                <p className={`font-display text-3xl font-extrabold ${RISK_TEXT[report.riskBand] || ''}`}>
                  {report.riskBand === 'None' ? 'No risk found' : `${report.riskBand} risk`}
                </p>
                <p className="text-muted">Security score. Higher is safer.</p>
                {changes.length > 0 && <p className="text-muted mt-1">Since the last scan: {changes.map((k) => `${lifecycle[k]} ${k}`).join(', ')}.</p>}
              </div>
            </div>
            {scan.summary && <p className="max-w-prose mt-4">{scan.summary}</p>}
            <div className="mt-3 -mx-2">
              <ThreatMeters counts={report.counts || {}} onPick={onPickSeverity} />
            </div>
            {report.scoringRationale?.length > 0 && (
              <details className="mt-2">
                <summary className="cursor-pointer link w-fit">How this score was worked out</summary>
                <ul className="list-disc pl-5 mt-1 text-muted">
                  {report.scoringRationale.map((line) => <li key={line}>{line}</li>)}
                </ul>
              </details>
            )}
          </section>
        </div>
      )}
      <dl className="panel enter grid grid-cols-2 sm:grid-cols-4 gap-4 px-5 py-4">
        <Fact label="Intensity">{INTENSITY[scan.intensity]?.label || 'Not recorded'}</Fact>
        <Fact label="Coverage">{{ web: 'Web', network: 'Network', hybrid: 'Web and network' }[scan.scanMode] || scan.scanMode}</Fact>
        <Fact label="Started">{formatDateTime(report.startedAt || scan.createdAt)}</Fact>
        <Fact label={duration ? 'Took' : 'Requests sent'}>
          {duration ? `${duration}, ${plural(scan.requestCount || 0, 'request')}` : <CountUp value={scan.requestCount || 0} />}
        </Fact>
      </dl>
    </div>
  );
}
