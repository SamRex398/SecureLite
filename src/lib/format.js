const relative = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export function formatDateTime(value) {
  if (!value) return 'Not recorded';
  return dateTime.format(new Date(value));
}

export function timeAgo(value) {
  const seconds = Math.round((new Date(value).getTime() - Date.now()) / 1000);
  const abs = Math.abs(seconds);
  if (abs < 60) return 'just now';
  if (abs < 3600) return relative.format(Math.round(seconds / 60), 'minute');
  if (abs < 86_400) return relative.format(Math.round(seconds / 3600), 'hour');
  return relative.format(Math.round(seconds / 86_400), 'day');
}

export function formatDuration(start, end) {
  if (!start || !end) return null;
  const total = Math.max(0, Math.round((new Date(end) - new Date(start)) / 1000));
  return total < 60 ? `${total} s` : `${Math.floor(total / 60)} min ${total % 60} s`;
}

export const plural = (count, word, many = `${word}s`) => `${count} ${count === 1 ? word : many}`;

export const SEVERITIES = ['critical', 'high', 'medium', 'low', 'info'];

// Class names are written out in full so Tailwind can find them.
export const SEVERITY = {
  critical: { label: 'Critical', text: 'text-critical', bg: 'bg-critical', tint: 'bg-critical/10' },
  high: { label: 'High', text: 'text-high', bg: 'bg-high', tint: 'bg-high/10' },
  medium: { label: 'Medium', text: 'text-medium', bg: 'bg-medium', tint: 'bg-medium/10' },
  low: { label: 'Low', text: 'text-low', bg: 'bg-low', tint: 'bg-low/10' },
  info: { label: 'Info', text: 'text-info', bg: 'bg-info', tint: 'bg-info/10' },
};

export const RISK_TEXT = {
  None: 'text-ok',
  Low: 'text-low',
  Medium: 'text-medium',
  High: 'text-high',
  Critical: 'text-critical',
};

export const RISK_BG = { None: 'bg-ok', Low: 'bg-low', Medium: 'bg-medium', High: 'bg-high', Critical: 'bg-critical' };

export const SCAN_STATUS = {
  queued: { label: 'Queued', text: 'text-info', dot: 'bg-info' },
  running: { label: 'Running', text: 'text-accent', dot: 'bg-accent animate-pulse' },
  paused: { label: 'Paused', text: 'text-medium', dot: 'bg-medium' },
  done: { label: 'Complete', text: 'text-ok', dot: 'bg-ok' },
  failed: { label: 'Failed', text: 'text-critical', dot: 'bg-critical' },
  cancelled: { label: 'Cancelled', text: 'text-muted', dot: 'bg-edge' },
};

export const TERMINAL = new Set(['done', 'failed', 'cancelled']);

export const INTENSITY = {
  passive: { label: 'Passive', hint: 'Observes how the target responds. No test payloads.' },
  'safe-active': { label: 'Safe active', hint: 'Adds non-destructive test requests to find real weaknesses.' },
  intrusive: { label: 'Intrusive', hint: 'Heavier testing. Needs confirmation for every scan.' },
  destructive: { label: 'Destructive', hint: 'Disabled unless the server explicitly allows it.' },
};

export const TRIAGE = {
  open: 'Open',
  false_positive: 'False positive',
  accepted_risk: 'Accepted risk',
  wont_fix: "Won't fix",
};

export const scanId = (scan) => scan?.id || scan?._id;
