import { useEffect, useRef, useState } from 'react';
import Icon from '../../../components/ui/Icon';
import Dialog from '../../../components/ui/Dialog';
import { useToast } from '../../../components/ui/Toast';
import { triageFinding } from '../hooks';
import { SEVERITIES, SEVERITY, TRIAGE, plural } from '../../../lib/format';

const LIFECYCLE = { new: 'New', persisting: 'Seen before', regressed: 'Came back' };
const CONFIDENCE = { confirmed: 'Confirmed', firm: 'Likely', tentative: 'Needs verification' };

function Block({ title, children }) {
  return (
    <div>
      <h4 className="font-bold mb-1">{title}</h4>
      {children}
    </div>
  );
}

function TriageDialog({ finding, onClose, onSaved }) {
  const { toast } = useToast();
  const [form, setForm] = useState({ state: 'false_positive', reason: '', owner: '', expires: '' });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (key) => (e) => { setForm((f) => ({ ...f, [key]: e.target.value })); setError(null); };

  const submit = async (e) => {
    e.preventDefault();
    if (form.reason.trim().length < 3) return setError('Give a reason of at least 3 characters.');
    setBusy(true);
    try {
      await triageFinding(finding.findingId, {
        state: form.state,
        reason: form.reason.trim(),
        owner: form.owner.trim(),
        expiresAt: form.expires ? new Date(`${form.expires}T23:59:59`).toISOString() : null,
      });
      toast('success', `Finding marked as ${TRIAGE[form.state].toLowerCase()}.`);
      onClose();
      await onSaved();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
    return undefined;
  };

  return (
    <Dialog title="Triage finding" onClose={onClose}>
      <form onSubmit={submit} className="space-y-3" noValidate>
        <p className="text-muted">
          “{finding.title}” will be hidden from open findings and reports. This applies to every scan in this engagement that contains it, and updates their scores.
        </p>
        <label className="block">
          <span className="block font-semibold mb-1">Decision</span>
          <select className="field" value={form.state} onChange={set('state')}>
            {['false_positive', 'accepted_risk', 'wont_fix'].map((s) => <option key={s} value={s}>{TRIAGE[s]}</option>)}
          </select>
        </label>
        <label className="block">
          <span className="block font-semibold mb-1">Reason</span>
          <textarea className="field" rows={3} maxLength={2000} value={form.reason} onChange={set('reason')} aria-invalid={Boolean(error)} />
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="block">
            <span className="block font-semibold mb-1">Owner (optional)</span>
            <input className="field" maxLength={200} value={form.owner} onChange={set('owner')} />
          </label>
          <label className="block">
            <span className="block font-semibold mb-1">Review by (optional)</span>
            <input type="date" className="field" value={form.expires} onChange={set('expires')} />
          </label>
        </div>
        <p className="text-xs text-muted">After the review date the finding shows as open again.</p>
        {error && <p role="alert" className="text-critical font-semibold">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn btn-secondary" onClick={onClose}>Keep open</button>
          <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save decision'}</button>
        </div>
      </form>
    </Dialog>
  );
}

function Finding({ finding, canTriage, onTriage, onReopen, focus }) {
  const [open, setOpen] = useState(false);
  const [seen, setSeen] = useState(0);
  const ref = useRef(null);
  const wanted = focus && focus.id === finding.fingerprint ? focus.n : 0;
  // Picked on the radar: open this one (adjusting state during render, not in an effect).
  if (wanted && wanted !== seen) {
    setSeen(wanted);
    setOpen(true);
  }

  useEffect(() => {
    if (!wanted) return;
    const calm = document.documentElement.dataset.motion === 'calm';
    ref.current?.scrollIntoView({ block: 'center', behavior: calm ? 'auto' : 'smooth' });
    ref.current?.querySelector('button')?.focus({ preventScroll: true });
  }, [wanted]);
  const severity = SEVERITY[finding.severity] || SEVERITY.info;
  const suppressed = (finding.triage || 'open') !== 'open';
  const links = (finding.references || []).filter((url) => /^https?:\/\//i.test(url));
  const { request, response } = finding.evidenceDetail || {};

  return (
    <li ref={ref} className={`border rounded-xl overflow-hidden bg-surface/50 transition-[border-color,box-shadow,transform] duration-200 hover:-translate-y-0.5 ${open ? 'border-accent/60 shadow-lg' : 'border-line hover:border-accent/60'}`}>
      <h3>
        <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="w-full flex items-stretch text-left hover:bg-sunken">
          <span className={`w-1.5 ${severity.bg} ${severity.text}`} style={{ boxShadow: '0 0 14px currentColor' }} aria-hidden="true" />
          <span className="flex-1 min-w-0 flex items-center gap-x-4 gap-y-1 flex-wrap px-3 py-3">
            <span className={`w-full sm:w-16 shrink-0 text-xs font-bold ${severity.text}`}>{severity.label}</span>
            <span className="flex-1 min-w-[12rem]">
              <span className="block font-semibold">{finding.title}</span>
              <span className="block font-mono text-xs text-muted truncate">{finding.endpoint}</span>
            </span>
            <span className="text-xs text-muted">
              {suppressed ? TRIAGE[finding.triage] : [CONFIDENCE[finding.confidence], LIFECYCLE[finding.lifecycle]].filter(Boolean).join(', ')}
            </span>
            <Icon name="chevron" className={`w-4 h-4 text-muted transition-transform duration-300 ${open ? 'rotate-180' : ''}`} />
          </span>
        </button>
      </h3>

      {open && (
        <div className="expand"><div>
        <div className="border-t border-line p-4 space-y-4">
          {finding.description && <p className="max-w-prose">{finding.description}</p>}
          <Block title="How to fix it"><p className="max-w-prose">{finding.remediation}</p></Block>
          <Block title="Evidence"><pre className="code-block" tabIndex={0}>{finding.evidence}</pre></Block>
          {(request || response) && (
            <div className="grid gap-4 lg:grid-cols-2">
              {request && <Block title="Request"><pre className="code-block" tabIndex={0}>{request}</pre></Block>}
              {response && <Block title="Response"><pre className="code-block" tabIndex={0}>{response}</pre></Block>}
            </div>
          )}
          {finding.affected?.length > 0 && (
            <Block title={`Affected (${finding.affected.length})`}>
              <ul className="font-mono text-xs space-y-0.5 break-all">{finding.affected.map((url) => <li key={url}>{url}</li>)}</ul>
            </Block>
          )}
          {(finding.cwe || finding.owasp || links.length > 0) && (
            <Block title="References">
              <p className="text-muted">{[finding.cwe, finding.owasp].filter(Boolean).join(', ')}</p>
              <ul className="break-all">{links.map((url) => <li key={url}><a className="link" href={url} target="_blank" rel="noopener noreferrer">{url}</a></li>)}</ul>
            </Block>
          )}
          {canTriage && finding.findingId && (
            <div className="pt-1">
              {suppressed
                ? <button type="button" className="btn btn-secondary btn-sm" onClick={() => onReopen(finding)}>Reopen finding</button>
                : <button type="button" className="btn btn-secondary btn-sm" onClick={() => onTriage(finding)}>Triage finding</button>}
            </div>
          )}
        </div>
        </div></div>
      )}
    </li>
  );
}

const bySeverity = (a, b) => SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity);

export default function FindingsList({ findings, completed, severity, onSeverity, onChanged, focus }) {
  const { toast } = useToast();
  const [triaging, setTriaging] = useState(null);
  const [showHidden, setShowHidden] = useState(false);

  const open = findings.filter((f) => (f.triage || 'open') === 'open').sort(bySeverity);
  const hidden = findings.filter((f) => (f.triage || 'open') !== 'open').sort(bySeverity);
  const filter = severity === 'all' || open.some((f) => f.severity === severity) ? severity : 'all';
  const shown = filter === 'all' ? open : open.filter((f) => f.severity === filter);

  const reopen = async (finding) => {
    try {
      await triageFinding(finding.findingId, { state: 'open', reason: '', owner: '', expiresAt: null });
      toast('success', 'Finding reopened.');
      await onChanged();
    } catch (e) {
      toast('error', `Couldn’t reopen the finding: ${e.message}`);
    }
  };

  const item = (f) => <Finding key={f.fingerprint} focus={focus} finding={f} canTriage={completed} onTriage={setTriaging} onReopen={reopen} />;

  return (
    <div className="space-y-3">
      {open.length > 0 && (
        <div className="flex gap-1.5 flex-wrap" role="group" aria-label="Filter by severity">
          {['all', ...SEVERITIES].map((s) => {
            const count = s === 'all' ? open.length : open.filter((f) => f.severity === s).length;
            if (!count) return null;
            return (
              <button key={s} type="button" aria-pressed={filter === s} onClick={() => onSeverity(s)} className={`rounded-full border px-3 min-h-[2rem] text-xs font-semibold ${filter === s ? 'bg-accent border-accent text-accent-ink' : 'border-edge hover:bg-accent/10'}`}>
                {s === 'all' ? 'All' : SEVERITY[s].label} {count}
              </button>
            );
          })}
        </div>
      )}

      {open.length === 0 && (
        <p className="py-6 text-center text-muted">
          {completed ? 'No open findings. See “Checks run” for what was tested and what was skipped.' : 'No findings were recorded before the scan stopped.'}
        </p>
      )}

      <ul key={filter} className="space-y-2 stagger">{shown.map(item)}</ul>

      {hidden.length > 0 && (
        <div className="pt-2">
          <button type="button" className="btn btn-quiet btn-sm" aria-expanded={showHidden} onClick={() => setShowHidden((v) => !v)}>
            {showHidden ? 'Hide' : 'Show'} {plural(hidden.length, 'triaged finding')}
          </button>
          {showHidden && <ul className="space-y-2 mt-2">{hidden.map(item)}</ul>}
        </div>
      )}

      {triaging && <TriageDialog finding={triaging} onClose={() => setTriaging(null)} onSaved={onChanged} />}
    </div>
  );
}
