import { useState } from 'react';
import Backdrop from './components/fx/Backdrop';
import { usePointerEffects } from './lib/motion';
import { ToastProvider, useToast } from './components/ui/Toast';
import AppHeader from './components/ui/AppHeader';
import ErrorBoundary from './components/ui/ErrorBoundary';
import Icon from './components/ui/Icon';
import { ConfirmDialog } from './components/ui/Dialog';
import Dashboard from './pages/Dashboard';
import EngagementPanel from './features/scans/components/EngagementPanel';
import ActivityPanel from './features/scans/components/ActivityPanel';
import { useChecks, useEngagements, useHealth, useKillSwitch } from './features/scans/hooks';
import { useRoute } from './lib/router';
import { BASE } from './lib/api';

function Banner({ tone, children, action }) {
  const tones = { critical: 'bg-critical/10 border-critical/60', warning: 'bg-medium/10 border-medium/60' };
  return (
    <div role="alert" className="enter px-3 sm:px-6 pt-3">
      <div className={`max-w-[88rem] mx-auto rounded-2xl border px-4 py-2.5 flex items-center gap-3 flex-wrap ${tones[tone]}`}>
        <Icon name="alert" className={`w-5 h-5 ${tone === 'critical' ? 'text-critical' : 'text-medium'}`} />
        <p className="flex-1 min-w-[14rem]">{children}</p>
        {action}
      </div>
    </div>
  );
}

function SystemBanners({ health, engagementError, killSwitch, onRelease }) {
  const keyRejected = engagementError?.status === 401;
  return (
    <>
      {killSwitch.engaged && (
        <Banner
          tone="critical"
          action={killSwitch.source === 'database' && <button type="button" className="btn btn-secondary btn-sm" onClick={onRelease}>Allow scans again</button>}
        >
          <strong>All scanning is stopped.</strong> No scan can start.
          {killSwitch.reason ? ` Reason: ${killSwitch.reason}.` : ''}
          {killSwitch.source === 'environment' ? ' Remove KILL_SWITCH from backend/.env and restart the API to resume.' : ''}
        </Banner>
      )}
      {health.state === 'offline' && (
        <Banner tone="critical">
          <strong>Can’t reach the API at {BASE}.</strong> Start it with <code className="font-mono">npm run start:api</code> in the backend folder. This page reconnects on its own.
        </Banner>
      )}
      {keyRejected && (
        <Banner tone="critical">
          <strong>The API rejected this app’s key.</strong> Make <code className="font-mono">VITE_API_KEY</code> in frontend/.env.local match the secret in <code className="font-mono">API_KEYS</code> in backend/.env, then restart the frontend.
        </Banner>
      )}
      {health.state === 'degraded' && (
        <Banner tone="warning">
          {health.database === 'down'
            ? 'The API can’t reach MongoDB, so nothing can be saved or loaded. Check the database connection.'
            : 'The API can’t reach Redis, so new scans will not run. Check the Redis connection.'}
        </Banner>
      )}
    </>
  );
}

function Shell() {
  const { section, param } = useRoute();
  usePointerEffects();
  const { toast } = useToast();
  const health = useHealth();
  const engagements = useEngagements();
  const checks = useChecks();
  const killSwitch = useKillSwitch();
  const [confirming, setConfirming] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  const setStopped = async (engaged) => {
    setBusy(true);
    try {
      await killSwitch.set(engaged, engaged ? reason.trim() : '');
      toast('success', engaged ? 'All scans stopped.' : 'Scanning is allowed again.');
      setConfirming(false);
      setReason('');
    } catch (e) {
      toast('error', `Couldn’t change the emergency stop: ${e.message}`);
    } finally {
      setBusy(false);
    }
  };

  const page = ['engagements', 'activity'].includes(section) ? section : 'scans';

  return (
    <>
      <a href="#main" onClick={(e) => { e.preventDefault(); document.getElementById('main').focus(); }} className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:top-2 focus:left-2 btn btn-primary">
        Skip to content
      </a>
      <AppHeader section={page} health={health.state} stopped={killSwitch.data.engaged} onStopAll={() => setConfirming(true)} />
      <SystemBanners health={health} engagementError={engagements.error} killSwitch={killSwitch.data} onRelease={() => setStopped(false)} />

      <main id="main" tabIndex={-1} className="max-w-[88rem] mx-auto px-4 sm:px-6 py-5 sm:py-6 outline-none">
        {/* Keyed by page so every switch replays the entrance. */}
        <div key={page} className="enter">
          <ErrorBoundary resetKey={param}>
            {page === 'scans' && <Dashboard param={param} engagements={engagements} checks={checks} stopped={killSwitch.data.engaged} />}
            {page === 'engagements' && <EngagementPanel param={param} engagements={engagements} />}
            {page === 'activity' && <ActivityPanel />}
          </ErrorBoundary>
        </div>
      </main>

      {confirming && (
        <ConfirmDialog
          title="Stop all scans?"
          body="Every running scan is aborted, and nobody can start a new one until scanning is allowed again."
          confirmLabel="Stop all scans"
          cancelLabel="Keep scanning"
          danger
          busy={busy}
          onConfirm={() => setStopped(true)}
          onClose={() => setConfirming(false)}
        >
          <label className="block">
            <span className="block font-semibold mb-1">Reason (optional)</span>
            <input className="field" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} placeholder="Client reported slow responses" />
          </label>
        </ConfirmDialog>
      )}
    </>
  );
}

/** A one-second intro, once per browser session. It never blocks clicks. */
function Boot() {
  const [show] = useState(() => {
    try {
      if (sessionStorage.getItem('securelite-booted')) return false;
      sessionStorage.setItem('securelite-booted', '1');
      return true;
    } catch {
      return false;
    }
  });
  if (!show) return null;
  return (
    <div className="boot" aria-hidden="true">
      <img src="/favicon.svg" alt="" className="w-20 h-20 rounded-2xl [animation:pop_0.7s_ease]" />
      <span className="font-display text-2xl font-extrabold gradient-text">SecureLite</span>
      <i />
    </div>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <Boot />
      <Backdrop />
      <Shell />
    </ToastProvider>
  );
}
