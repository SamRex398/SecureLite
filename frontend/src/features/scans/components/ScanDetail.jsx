import { useRef, useState } from 'react';
import ScanOverview from './ScanOverview';
import ScanProgress from './ScanProgress';
import FindingsList from './FindingsList';
import ServicesList from './ServicesList';
import ChecksList from './ChecksList';
import RecommendationsList from './RecommendationsList';
import ExportButtons from './ExportButtons';
import Icon from '../../../components/ui/Icon';
import { ConfirmDialog } from '../../../components/ui/Dialog';
import { useToast } from '../../../components/ui/Toast';
import { retestScan } from '../hooks';
import { useIndicator } from '../../../lib/motion';
import { navigate } from '../../../lib/router';
import { SCAN_STATUS, TERMINAL, plural, scanId } from '../../../lib/format';

function Tabs({ tabs, current, onChange }) {
  const refs = useRef({});
  const { containerRef, indicatorRef } = useIndicator(`${current}:${tabs.map((t) => t.count).join()}`);
  const onKeyDown = (e) => {
    const index = tabs.findIndex((t) => t.key === current);
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const next = tabs[(index + step + tabs.length) % tabs.length].key;
    onChange(next);
    refs.current[next]?.focus();
  };
  return (
    <div ref={containerRef} role="tablist" aria-label="Scan results" className="relative flex gap-1 border-b border-line overflow-x-auto" onKeyDown={onKeyDown}>
      <span ref={indicatorRef} className="indicator bottom-0 h-[3px] rounded-full bg-gradient-to-r from-accent to-accent2" aria-hidden="true" />
      {tabs.map((t) => (
        <button
          key={t.key}
          ref={(node) => { refs.current[t.key] = node; }}
          type="button"
          role="tab"
          id={`tab-${t.key}`}
          aria-selected={current === t.key}
          data-active={current === t.key}
          aria-controls="tab-panel"
          tabIndex={current === t.key ? 0 : -1}
          onClick={() => onChange(t.key)}
          className={`px-4 h-12 font-semibold whitespace-nowrap transition-colors ${current === t.key ? 'text-accent' : 'text-muted hover:text-ink'}`}
        >
          {t.label}
          {t.count !== undefined && <span className="ml-2 text-xs bg-sunken rounded-full px-2 py-0.5">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

export default function ScanDetail({ scan, engagement, checks, onChanged }) {
  const { toast } = useToast();
  const [tab, setTab] = useState('findings');
  const [severity, setSeverity] = useState('all');
  const [confirmRetest, setConfirmRetest] = useState(false);
  const [busy, setBusy] = useState(false);
  const [focus, setFocus] = useState(null);

  const changeTab = (key) => { setFocus(null); setTab(key); };
  const openFinding = (finding) => {
    setSeverity('all');
    setTab('findings');
    setFocus((previous) => ({ id: finding.fingerprint, n: (previous?.n || 0) + 1 }));
  };

  const status = SCAN_STATUS[scan.status] || SCAN_STATUS.queued;
  const finished = TERMINAL.has(scan.status);
  const findings = scan.findings || [];
  const openFindings = findings.filter((f) => (f.triage || 'open') === 'open');

  const tabs = [
    { key: 'findings', label: 'Findings', count: openFindings.length },
    { key: 'services', label: 'Services', count: scan.services?.length || 0 },
    { key: 'checks', label: 'Checks run', count: Object.keys(scan.checkResults || {}).length },
    { key: 'next', label: 'Next steps', count: scan.recommendations?.length || 0 },
    ...(scan.status === 'done' ? [{ key: 'report', label: 'Report' }] : []),
  ];

  const retest = async () => {
    setBusy(true);
    try {
      const next = await retestScan(scanId(scan));
      toast('success', 'Retest started.');
      navigate(`/scans/${next.id}`);
    } catch (e) {
      toast('error', `Couldn’t start the retest: ${e.message}`);
      setConfirmRetest(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <article className="space-y-4">
      <header className="flex items-start gap-3 flex-wrap">
        <div className="flex-1 min-w-[16rem]">
          <h1 className="!font-mono text-base sm:text-xl font-bold break-all">{scan.normalizedTarget || scan.target}</h1>
          <p className="text-muted flex items-center gap-2 flex-wrap">
            <span className={`w-2 h-2 rounded-full ${status.dot}`} aria-hidden="true" />
            <span className={`font-semibold ${status.text}`}>{status.label}</span>
            {engagement && <span>under <a className="link" href={`#/engagements/${engagement.id}`}>{engagement.clientName}: {engagement.name}</a></span>}
            {scan.retestOf && <span>(retest of an <a className="link" href={`#/scans/${scan.retestOf}`}>earlier scan</a>)</span>}
          </p>
        </div>
        {scan.status === 'done' && scan.engagementId && openFindings.length > 0 && (
          <button type="button" className="btn btn-secondary" onClick={() => setConfirmRetest(true)}><Icon name="retry" />Retest findings</button>
        )}
        {scan.status === 'done' && (
          <button type="button" className="btn btn-primary" onClick={() => changeTab('report')}><Icon name="download" />Get report</button>
        )}
      </header>

      {!scan.engagementId && (
        <p className="enter rounded-2xl border border-line bg-sunken/80 px-4 py-3 text-muted">
          This scan was made by an earlier version of SecureLite, so retest and triage aren’t available for it.
        </p>
      )}
      {!finished && <ScanProgress scan={scan} checks={checks} onChanged={onChanged} />}
      {scan.status === 'failed' && (
        <div role="alert" className="enter rounded-2xl border border-critical/60 bg-critical/10 p-4">
          <h2 className="font-bold">This scan failed</h2>
          <p>{scan.report?.errorMessage || 'No further detail was recorded. Check the worker’s terminal output.'}</p>
        </div>
      )}
      {scan.status === 'cancelled' && (
        <div className="enter rounded-2xl border border-line bg-sunken/80 p-4">
          <h2 className="font-bold">This scan was cancelled</h2>
          <p className="text-muted">{scan.report?.errorMessage || 'Results below may be incomplete.'}</p>
        </div>
      )}

      <ScanOverview scan={scan} onPickSeverity={(s) => { setSeverity(s); changeTab('findings'); }} onPickFinding={openFinding} />

      {finished && (
        <section className="panel enter overflow-hidden">
          <Tabs tabs={tabs} current={tab} onChange={changeTab} />
          <div key={tab} role="tabpanel" id="tab-panel" aria-labelledby={`tab-${tab}`} className="enter p-4 sm:p-5">
            {tab === 'findings' && <FindingsList findings={findings} completed={scan.status === 'done'} severity={severity} onSeverity={setSeverity} onChanged={onChanged} focus={focus} />}
            {tab === 'services' && <ServicesList services={scan.services} />}
            {tab === 'checks' && <ChecksList results={scan.checkResults} checks={checks} />}
            {tab === 'next' && <RecommendationsList recommendations={scan.recommendations} />}
            {tab === 'report' && <ExportButtons scan={scan} />}
          </div>
        </section>
      )}

      {confirmRetest && (
        <ConfirmDialog
          title={`Retest ${plural(openFindings.length, 'finding')}?`}
          body={`This sends test traffic to ${scan.host} again, running only the checks that produced open findings. It must still be inside the testing window.`}
          confirmLabel={busy ? 'Starting…' : 'Start retest'}
          busy={busy}
          onConfirm={retest}
          onClose={() => setConfirmRetest(false)}
        />
      )}
    </article>
  );
}
