import { useState } from 'react';
import Icon from '../../../components/ui/Icon';
import { useToast } from '../../../components/ui/Toast';
import { BASE, fetchBlob, saveBlob } from '../../../lib/api';
import { createShareLink } from '../hooks';
import { formatDateTime, scanId } from '../../../lib/format';

const FORMATS = [
  { key: 'html', label: 'Web page', action: 'Open', hint: 'Read it in a new tab.' },
  { key: 'csv', label: 'Spreadsheet (CSV)', action: 'Download', hint: 'One row per finding.' },
  { key: 'json', label: 'Data (JSON)', action: 'Download', hint: 'For other tools.' },
];

export default function ExportButtons({ scan }) {
  const { toast } = useToast();
  const [busy, setBusy] = useState(null);
  const [password, setPassword] = useState('');
  const [share, setShare] = useState({ format: 'html', ttlMinutes: 1440 });
  const [link, setLink] = useState(null);
  const id = scanId(scan);
  const fileBase = `securelite-${(scan.host || id).replace(/[^a-z0-9]/gi, '-')}`;
  const shortPassword = password.length > 0 && password.length < 8;

  const run = async (key, work) => {
    setBusy(key);
    try {
      await work();
    } catch (e) {
      toast('error', e.message);
    } finally {
      setBusy(null);
    }
  };

  const download = (format) => run(format, async () => {
    const blob = await fetchBlob(`/scan/${id}/report.${format}`);
    if (format === 'html') {
      // The report carries its own no-script CSP meta tag, which still applies when opened from a blob URL.
      window.open(URL.createObjectURL(new Blob([blob], { type: 'text/html' })), '_blank', 'noopener');
      return;
    }
    saveBlob(blob, `${fileBase}.${format}`);
  });

  const downloadPdf = (e) => {
    e.preventDefault();
    if (shortPassword) return;
    run('pdf', async () => {
      const options = password ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password }) } : {};
      saveBlob(await fetchBlob(`/scan/${id}/report.pdf`, options), `${fileBase}.pdf`);
    });
  };

  const downloadHar = () => run('har', async () => saveBlob(await fetchBlob(`/scan/${id}/har`), `${fileBase}.har`));

  const makeLink = (e) => {
    e.preventDefault();
    run('share', async () => {
      const data = await createShareLink(id, { format: share.format, ttlMinutes: Number(share.ttlMinutes) });
      setLink({ url: new URL(`${BASE}${data.path}`, window.location.origin).href, expiresAt: data.expiresAt });
    });
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link.url);
      toast('success', 'Link copied.');
    } catch {
      toast('error', 'Couldn’t copy. Select the link and copy it by hand.');
    }
  };

  return (
    <div className="grid gap-8 lg:grid-cols-2 stagger">
      <section>
        <h2 className="text-lg font-bold mb-3">Download</h2>
        <form onSubmit={downloadPdf} className="rounded-xl border border-accent/40 bg-accent/10 p-4 mb-3">
          <label htmlFor="pdf-password" className="block font-semibold mb-1">PDF report for the client</label>
          <div className="flex gap-2 flex-wrap">
            <input id="pdf-password" type="password" autoComplete="new-password" className="field flex-1 !w-auto min-w-[10rem]" placeholder="Password (optional)" value={password} onChange={(e) => setPassword(e.target.value)} aria-invalid={shortPassword} aria-describedby="pdf-help" maxLength={128} />
            <button type="submit" className="btn btn-primary" disabled={busy !== null || shortPassword}>
              <Icon name="download" />{busy === 'pdf' ? 'Preparing…' : 'Download PDF'}
            </button>
          </div>
          <p id="pdf-help" className={`text-xs mt-1 ${shortPassword ? 'text-critical' : 'text-muted'}`}>A password needs at least 8 characters. Send it separately from the file.</p>
        </form>
        <ul className="divide-y divide-line">
          {FORMATS.map((f) => (
            <li key={f.key} className="flex items-center gap-3 py-2">
              <span className="flex-1">
                <span className="block font-semibold">{f.label}</span>
                <span className="block text-xs text-muted">{f.hint}</span>
              </span>
              <button type="button" className="btn btn-secondary btn-sm" disabled={busy !== null} onClick={() => download(f.key)}>{busy === f.key ? 'Preparing…' : f.action}</button>
            </li>
          ))}
          {scan.harEvidenceId && (
            <li className="flex items-center gap-3 py-2">
              <span className="flex-1">
                <span className="block font-semibold">Network traffic (HAR)</span>
                <span className="block text-xs text-muted">May contain sensitive data from the target.</span>
              </span>
              <button type="button" className="btn btn-secondary btn-sm" disabled={busy !== null} onClick={downloadHar}>Download</button>
            </li>
          )}
        </ul>
      </section>

      <section>
        <h2 className="text-lg font-bold mb-1">Share a link</h2>
        <p className="text-muted mb-3">Anyone with the link can read this report until it expires. No key needed.</p>
        <form onSubmit={makeLink} className="flex gap-2 flex-wrap items-end">
          <label className="block">
            <span className="block font-semibold mb-1">Format</span>
            <select className="field" value={share.format} onChange={(e) => setShare({ ...share, format: e.target.value })}>
              <option value="html">Web page</option>
              <option value="pdf">PDF</option>
              <option value="json">JSON</option>
            </select>
          </label>
          <label className="block">
            <span className="block font-semibold mb-1">Expires after</span>
            <select className="field" value={share.ttlMinutes} onChange={(e) => setShare({ ...share, ttlMinutes: e.target.value })}>
              <option value={60}>1 hour</option>
              <option value={1440}>1 day</option>
              <option value={10080}>7 days</option>
            </select>
          </label>
          <button type="submit" className="btn btn-secondary" disabled={busy !== null}><Icon name="link" />Create link</button>
        </form>
        {link && (
          <div className="mt-3">
            <div className="flex gap-2">
              <input className="field font-mono !text-xs" readOnly value={link.url} aria-label="Share link" onFocus={(e) => e.target.select()} />
              <button type="button" className="btn btn-primary" onClick={copy}>Copy</button>
            </div>
            <p className="text-xs text-muted mt-1">Expires {formatDateTime(link.expiresAt)}.</p>
          </div>
        )}
      </section>
    </div>
  );
}
