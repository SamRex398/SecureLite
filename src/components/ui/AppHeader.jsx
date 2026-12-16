import Icon from './Icon';
import { useNow } from '../../features/scans/components/AuthorizationStrip';
import { useIndicator } from '../../lib/motion';
import { toggleMotion, toggleTheme, useCalm, useThemeName } from '../../lib/theme';

const NAV = [
  { key: 'scans', label: 'Scans', icon: 'radar' },
  { key: 'engagements', label: 'Engagements', icon: 'shield' },
  { key: 'activity', label: 'Activity', icon: 'pulse' },
];

const HEALTH = {
  checking: { dot: 'bg-info', label: 'Connecting' },
  ok: { dot: 'bg-ok', label: 'All systems up' },
  degraded: { dot: 'bg-medium', label: 'Degraded' },
  offline: { dot: 'bg-critical', label: 'API offline' },
};

const iconButton = 'btn btn-quiet btn-sm !px-2.5 !text-ink';

function Clock() {
  const now = useNow(1000);
  return <time className="hidden xl:block font-mono text-xs text-muted tabular-nums">{new Date(now).toLocaleTimeString()}</time>;
}

export default function AppHeader({ section, health, stopped, onStopAll }) {
  const state = HEALTH[health] || HEALTH.checking;
  const theme = useThemeName();
  const calm = useCalm();
  const { containerRef, indicatorRef } = useIndicator(section);

  return (
    <header className="sticky top-0 z-30 px-3 sm:px-6 pt-3">
      <div className="panel max-w-[88rem] mx-auto px-3 sm:px-4 py-2 flex flex-wrap items-center gap-x-5 gap-y-1 backdrop-blur-xl">
        <a href="#/scans" className="flex items-center gap-2.5 h-11 group">
          <span className="relative w-9 h-9 grid place-items-center">
            <span className="absolute inset-0 rounded-full border-2 border-dashed border-accent/70 [animation:spin-slow_14s_linear_infinite]" aria-hidden="true" />
            <img src="/favicon.svg" alt="" className="w-6 h-6 rounded-md transition-transform duration-300 group-hover:scale-110" />
          </span>
          <span className="font-display text-lg font-extrabold gradient-text">SecureLite</span>
        </a>

        <nav aria-label="Main" ref={containerRef} className="relative order-last w-full wide:order-none wide:w-auto flex gap-1">
          <span ref={indicatorRef} className="indicator top-0 bottom-0 rounded-xl bg-accent/15 border border-accent/50" aria-hidden="true" />
          {NAV.map((item) => (
            <a
              key={item.key}
              href={`#/${item.key}`}
              data-active={section === item.key}
              aria-current={section === item.key ? 'page' : undefined}
              className={`relative flex items-center justify-center gap-2 flex-1 wide:flex-none px-3.5 h-10 rounded-xl font-semibold transition-colors ${section === item.key ? 'text-accent' : 'text-muted hover:text-ink'}`}
            >
              <Icon name={item.icon} />
              {item.label}
            </a>
          ))}
        </nav>

        <div className="ml-auto flex items-center gap-1 sm:gap-2">
          <span className="flex items-center gap-2 text-xs text-muted mr-1">
            <span className="relative flex w-2.5 h-2.5" aria-hidden="true">
              <span className={`absolute inset-0 rounded-full ${state.dot} [animation:ping-ring_2s_ease-out_infinite]`} />
              <span className={`relative w-2.5 h-2.5 rounded-full ${state.dot}`} />
            </span>
            <span className="sr-only lg:not-sr-only">{state.label}</span>
          </span>
          <Clock />
          <button type="button" onClick={toggleMotion} className={iconButton} aria-pressed={!calm} aria-label="Animation effects" title={calm ? 'Effects off. Click to animate.' : 'Effects on. Click to calm.'}>
            <Icon name="spark" className={`w-5 h-5 ${calm ? 'text-muted' : 'text-accent'}`} />
          </button>
          <button type="button" onClick={toggleTheme} className={iconButton} aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`} title="Light / dark">
            <span key={theme} className="[animation:spin-slow_0.6s_ease]"><Icon name={theme === 'dark' ? 'sun' : 'moon'} className="w-5 h-5" /></span>
          </button>
          {!stopped && (
            <button type="button" onClick={onStopAll} className="btn btn-danger btn-sm">
              <Icon name="stop" />
              <span className="sr-only sm:not-sr-only">Stop all scans</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
