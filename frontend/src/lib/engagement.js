/** Why an engagement can or cannot be scanned right now. The server enforces the same rules. */
export function readiness(engagement, now) {
  if (!engagement) return { ready: false, key: 'none', label: 'No engagement', reason: 'Choose an engagement.' };
  if (engagement.status !== 'active') return { ready: false, key: 'closed', label: 'Closed', reason: 'This engagement is closed.' };
  if (!engagement.authorized) return { ready: false, key: 'letter', label: 'Needs letter', reason: 'Upload the signed authorization letter before scanning.' };
  if (now < new Date(engagement.testingWindow.start).getTime()) return { ready: false, key: 'early', label: 'Not started', reason: 'The testing window has not opened yet.' };
  if (now > new Date(engagement.testingWindow.end).getTime()) return { ready: false, key: 'ended', label: 'Window ended', reason: 'The testing window has closed.' };
  return { ready: true, key: 'ready', label: 'Ready to test', reason: '' };
}
