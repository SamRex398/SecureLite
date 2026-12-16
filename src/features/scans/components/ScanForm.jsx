import { useState } from 'react';
import AuthorizationStrip, { useNow } from './AuthorizationStrip';
import Radar from '../../../components/fx/Radar';
import Icon from '../../../components/ui/Icon';
import { readiness } from '../../../lib/engagement';
import { INTENSITY } from '../../../lib/format';

// Intrusive scans need an explicit per-scan confirmation; they are started through the API for now.
const UI_INTENSITIES = ['passive', 'safe-active'];

export default function ScanForm({ engagements, loadingEngagements, stopped, onSubmit }) {
  const now = useNow();
  const [target, setTarget] = useState('');
  const [chosenId, setChosenId] = useState('');
  const [chosenIntensity, setIntensity] = useState('');
  const [captureHar, setCaptureHar] = useState(false);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const active = engagements.filter((e) => e.status === 'active');
  // Default to the newest engagement that can be tested right now.
  const engagement = active.find((e) => e.id === chosenId) || active.find((e) => readiness(e, now).ready) || active[0];
  const gate = readiness(engagement, now);
  const levels = UI_INTENSITIES.filter((level) => engagement?.allowedIntensity !== 'passive' || level === 'passive');
  const intensity = levels.includes(chosenIntensity) ? chosenIntensity : levels[levels.length - 1];

  const submit = async (e) => {
    e.preventDefault();
    const value = target.trim();
    if (!value) return setError('Enter a URL, hostname or IP address.');
    if (/^\S+\/\d{1,3}$/.test(value) && !/^https?:\/\//i.test(value)) {
      return setError('Address ranges can’t be scanned yet. Enter one host at a time.');
    }
    setError(null);
    setBusy(true);
    try {
      await onSubmit({ engagementId: engagement.id, target: value, intensity, captureHar });
    } catch (err) {
      setError(err.message || 'The scan could not be started.');
    } finally {
      setBusy(false);
    }
    return undefined;
  };

  if (loadingEngagements) return <div className="skeleton h-80" aria-label="Loading engagements" />;

  if (!active.length) {
    return (
      <section className="panel p-6 sm:p-10 max-w-2xl">
        <h1 className="text-2xl font-bold mb-2">Start with an engagement</h1>
        <p className="text-muted mb-6 max-w-prose">
          An engagement records what a client has authorized: the assets you may test, when, and how hard. Every scan runs under one.
        </p>
        <ol className="space-y-3 mb-6 list-decimal pl-5 marker:font-bold marker:text-accent">
          <li>Create the engagement with its scope and testing window.</li>
          <li>Upload the signed authorization letter.</li>
          <li>Scan any target inside the scope.</li>
        </ol>
        <a href="#/engagements/new" className="btn btn-primary">Create engagement</a>
      </section>
    );
  }

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,24rem)] items-start stagger">
      <form onSubmit={submit} className="panel p-5 sm:p-6 space-y-5" noValidate>
        <div>
          <h1 className="text-3xl font-extrabold gradient-text w-fit">New scan</h1>
          <p className="text-muted">Pick the engagement, lock the target, launch.</p>
        </div>

        <label className="block">
          <span className="block font-semibold mb-1">Engagement</span>
          <select className="field" value={engagement.id} onChange={(e) => { setChosenId(e.target.value); setError(null); }}>
            {active.map((e) => (
              <option key={e.id} value={e.id}>{`${e.clientName}: ${e.name} (${readiness(e, now).label.toLowerCase()})`}</option>
            ))}
          </select>
        </label>

        <div>
          <label htmlFor="target" className="block font-semibold mb-1">Target</label>
          <input
            id="target"
            className="field font-mono !text-base !min-h-[3rem]"
            value={target}
            onChange={(e) => { setTarget(e.target.value); setError(null); }}
            placeholder="https://app.client.com"
            autoComplete="off"
            spellCheck="false"
            aria-invalid={Boolean(error)}
            aria-describedby="target-help"
            autoFocus
          />
          <p id="target-help" className="text-xs text-muted mt-1">A URL, hostname or IP address inside the scope.</p>
        </div>

        <fieldset>
          <legend className="font-semibold mb-1.5">Intensity</legend>
          <div className="grid sm:grid-cols-2 gap-2">
            {levels.map((level) => (
              <label key={level} className={`tilt flex gap-3 rounded-xl border p-3 cursor-pointer ${intensity === level ? 'border-accent bg-accent/15 shadow-[0_0_28px_-10px_rgb(var(--accent))]' : 'border-edge hover:border-accent'}`}>
                <input type="radio" name="intensity" className="mt-1 accent-[rgb(var(--accent))]" checked={intensity === level} onChange={() => setIntensity(level)} />
                <span>
                  <span className="block font-semibold">{INTENSITY[level].label}</span>
                  <span className="block text-xs text-muted">{INTENSITY[level].hint}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        <label className="flex items-start gap-3 cursor-pointer">
          <input type="checkbox" className="mt-1 accent-[rgb(var(--accent))]" checked={captureHar} onChange={(e) => setCaptureHar(e.target.checked)} />
          <span>
            <span className="block font-semibold">Record network traffic (HAR)</span>
            <span className="block text-xs text-muted">Keeps every request and response as evidence you can download.</span>
          </span>
        </label>

        {error && <p role="alert" className="text-critical font-semibold">{error}</p>}

        <div className="flex items-center gap-3 flex-wrap">
          <button type="submit" className="btn btn-primary !min-h-[3rem] !px-8 !text-base" disabled={busy || stopped || !gate.ready}>
            <Icon name="radar" className={`w-5 h-5 ${busy ? '[animation:spin-slow_0.8s_linear_infinite]' : ''}`} />
            {busy ? 'Starting scan…' : 'Start scan'}
          </button>
          {(stopped || !gate.ready) && (
            <p className="text-high font-semibold">
              {stopped ? 'All scanning is stopped.' : gate.reason}{' '}
              {!stopped && <a className="link" href={`#/engagements/${engagement.id}`}>Open engagement</a>}
            </p>
          )}
        </div>
      </form>

      <aside className="panel p-5" aria-label="Authorization for this engagement">
        <Radar tone={gate.ready && !stopped ? 'accent' : 'high'} className="!max-w-[15rem] mb-5">
          <Icon name="shield" className="w-7 h-7 mx-auto mb-1" />
          <span className="font-display font-bold">{stopped ? 'Stopped' : gate.ready ? (target.trim() ? 'Target set' : 'Ready') : 'Locked'}</span>
          {target.trim() && <span className="block font-mono text-xs text-muted break-all line-clamp-2">{target.trim()}</span>}
        </Radar>
        <h2 className="text-lg font-bold">{engagement.clientName}</h2>
        <p className="text-muted mb-4">{engagement.name}</p>
        <AuthorizationStrip engagement={engagement} now={now} />
      </aside>
    </div>
  );
}
