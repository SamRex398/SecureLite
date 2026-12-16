import { useState } from 'react';
import CountUp from '../../../components/fx/CountUp';
import Radar from '../../../components/fx/Radar';
import Icon from '../../../components/ui/Icon';
import { ConfirmDialog } from '../../../components/ui/Dialog';
import { useToast } from '../../../components/ui/Toast';
import { controlScan } from '../hooks';
import { plural, scanId } from '../../../lib/format';

const PHASE = { queued: 'Waiting in the queue', discovery: 'Discovering ports and services', checks: 'Running security checks' };
const STEPS = ['Queued', 'Discovery', 'Checks', 'Report'];
const STEP_OF = { queued: 0, discovery: 1, checks: 2 };

export default function ScanProgress({ scan, checks, onChanged }) {
  const { toast } = useToast();
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const [feed, setFeed] = useState([]);
  const progress = scan.progress || {};
  const percent = Math.round(progress.percent || 0);
  const paused = scan.status === 'paused' || scan.control?.state === 'pause';
  const current = progress.currentCheck && (checks[progress.currentCheck]?.name || progress.currentCheck);
  const step = percent >= 100 ? 3 : STEP_OF[progress.phase] ?? (scan.status === 'queued' ? 0 : 1);

  // A running log of the checks this page has actually seen go by.
  if (current && feed[0] !== current) setFeed([current, ...feed.filter((name) => name !== current)].slice(0, 5));

  const act = async (action) => {
    setPending(true);
    try {
      await controlScan(scanId(scan), action);
      await onChanged();
    } catch (e) {
      toast('error', `Couldn’t ${action} the scan: ${e.message}`);
    } finally {
      setPending(false);
      setConfirming(false);
    }
  };

  const heading = paused ? 'Paused' : PHASE[progress.phase] || 'Working';

  return (
    <section className="panel enter p-5 overflow-hidden" aria-label="Scan progress">
      {!paused && <span className="scanline" aria-hidden="true" />}
      <div className="grid gap-6 md:grid-cols-[17rem_minmax(0,1fr)] items-center">
        <Radar tone={paused ? 'medium' : 'accent'}>
          <CountUp value={percent} className="font-display text-3xl font-extrabold" />
          <span className="text-xs text-muted">percent</span>
        </Radar>

        <div className="min-w-0 space-y-4">
          <div>
            <h2 className="text-xl font-bold" aria-live="polite">{heading}</h2>
            <p className="text-muted">
              {scan.status === 'queued' && 'If this doesn’t move, start the worker: npm run start:worker.'}
              {scan.status !== 'queued' && (current ? `Now: ${current}` : 'Results appear when the scan finishes.')}
            </p>
          </div>

          <ol className="grid grid-cols-4 gap-2" aria-label="Stages">
            {STEPS.map((label, i) => (
              <li key={label} aria-current={i === step ? 'step' : undefined}>
                <span className="block h-1.5 rounded-full bg-sunken overflow-hidden">
                  {i <= step && <span className={`block h-full origin-left [animation:grow-x_0.8s_ease] ${i === step && !paused ? 'progress-stripes' : 'bg-accent'}`} />}
                </span>
                <span className={`flex items-center gap-1 mt-1.5 text-xs ${i === step ? 'font-bold text-accent' : 'text-muted'}`}>
                  {i < step && <Icon name="check" className="w-3.5 h-3.5 text-ok" />}
                  {label}
                </span>
              </li>
            ))}
          </ol>

          <div>
            <div className="h-3 rounded-full bg-sunken border border-line overflow-hidden" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} aria-label="Scan completion">
              <div className={`h-full rounded-full transition-[width] duration-700 ${paused ? 'bg-medium' : 'progress-stripes'}`} style={{ width: `${percent}%` }} />
            </div>
            <div className="flex justify-between mt-1.5 text-xs text-muted">
              <span>{percent}%{progress.total ? `, ${progress.completed} of ${plural(progress.total, 'check')}` : ''}</span>
              {scan.requestCount > 0 && <span>{plural(scan.requestCount, 'request')} sent</span>}
            </div>
          </div>

          {feed.length > 0 && (
            <ul className="rounded-xl bg-sunken/70 border border-line px-3 py-2 font-mono text-xs space-y-1" aria-label="Recent checks">
              {feed.map((name, i) => (
                <li key={name} className={`toast flex gap-2 ${i ? 'text-muted' : 'text-ink'}`}>
                  <span className={i ? 'text-ok' : 'text-accent'} aria-hidden="true">{i ? '✓' : '▸'}</span>
                  {name}
                </li>
              ))}
            </ul>
          )}

          <div className="flex gap-2 flex-wrap">
            <button type="button" className="btn btn-secondary" disabled={pending} onClick={() => act(paused ? 'resume' : 'pause')}>{paused ? 'Resume' : 'Pause'}</button>
            <button type="button" className="btn btn-danger" disabled={pending} onClick={() => setConfirming(true)}>Cancel scan</button>
          </div>
        </div>
      </div>
      {confirming && (
        <ConfirmDialog
          title="Cancel this scan?"
          body="It stops sending requests. A cancelled scan can’t be resumed."
          confirmLabel="Cancel scan"
          cancelLabel="Keep scanning"
          danger
          busy={pending}
          onConfirm={() => act('cancel')}
          onClose={() => setConfirming(false)}
        />
      )}
    </section>
  );
}
