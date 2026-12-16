import { useSyncExternalStore } from 'react';

// Hash routing: gives back/forward and shareable links without a router dependency or server rewrites.
const subscribe = (callback) => {
  window.addEventListener('hashchange', callback);
  return () => window.removeEventListener('hashchange', callback);
};

export function useRoute() {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash);
  const [section = 'scans', param = null] = hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  return { section, param };
}

/** Same as navigate, but without adding a history entry (so Back doesn't bounce). */
export function redirect(path) {
  window.location.replace(`#${path}`);
}

export function navigate(path) {
  window.location.hash = path;
}
