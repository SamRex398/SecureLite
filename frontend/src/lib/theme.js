import { useSyncExternalStore } from 'react';

// Two display preferences, kept on <html> so CSS and canvas code can read them:
// data-theme = light | dark, data-motion = full | calm.
const KEYS = { theme: 'securelite-theme', motion: 'securelite-motion' };
const EVENT = 'securelite-appearance';

function read(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null; // Storage can be unavailable; fall back to the system preference.
  }
}

function save(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // The choice then lasts only for this visit.
  }
}

const prefers = (query) => Boolean(window.matchMedia?.(query).matches);

function apply(name, value) {
  document.documentElement.dataset[name] = value;
  window.dispatchEvent(new Event(EVENT));
}

/** Runs before the first render so the page never flashes the wrong theme. */
export function initAppearance() {
  const root = document.documentElement.dataset;
  const theme = read(KEYS.theme);
  const motion = read(KEYS.motion);
  root.theme = theme === 'light' || theme === 'dark' ? theme : prefers('(prefers-color-scheme: light)') ? 'light' : 'dark';
  root.motion = motion === 'full' || motion === 'calm' ? motion : prefers('(prefers-reduced-motion: reduce)') ? 'calm' : 'full';
}

const subscribe = (callback) => {
  window.addEventListener(EVENT, callback);
  return () => window.removeEventListener(EVENT, callback);
};

export const useThemeName = () => useSyncExternalStore(subscribe, () => document.documentElement.dataset.theme || 'dark');
export const useCalm = () => useSyncExternalStore(subscribe, () => document.documentElement.dataset.motion === 'calm');

export function toggleMotion() {
  const next = document.documentElement.dataset.motion === 'calm' ? 'full' : 'calm';
  save(KEYS.motion, next);
  apply('motion', next);
}

/** Switches theme; where supported, the new one spreads out in a circle from the click. */
export function toggleTheme(event) {
  const root = document.documentElement;
  const next = root.dataset.theme === 'dark' ? 'light' : 'dark';
  save(KEYS.theme, next);
  if (!document.startViewTransition || root.dataset.motion === 'calm') {
    apply('theme', next);
    return;
  }
  const box = event.currentTarget.getBoundingClientRect();
  const x = box.left + box.width / 2;
  const y = box.top + box.height / 2;
  const radius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
  const transition = document.startViewTransition(() => apply('theme', next));
  transition.ready
    .then(() => root.animate(
      { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
      { duration: 650, easing: 'cubic-bezier(0.4, 0, 0.2, 1)', pseudoElement: '::view-transition-new(root)' },
    ))
    .catch(() => {}); // A skipped transition still applies the theme.
}
