import { useState } from 'react';
import AuthorizationStrip, { useNow } from './AuthorizationStrip';
import Icon from '../../../components/ui/Icon';
import { ConfirmDialog } from '../../../components/ui/Dialog';
import { useToast } from '../../../components/ui/Toast';
import { fetchBlob, saveBlob } from '../../../lib/api';
import { navigate } from '../../../lib/router';
import { readiness } from '../../../lib/engagement';
import { INTENSITY, formatDateTime } from '../../../lib/format';

const lines = (text) => text.split(/[\n,]/).map((line) => line.trim()).filter(Boolean);
const TONE = { ready: 'text-ok', closed: 'text-muted', letter: 'text-high', early: 'text-info', ended: 'text-high' };

function defaultWindow() {
  const start = new Date();
  const end = new Date(start.getTime() + 7 * 86_400_000);
  const local = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
  return { start: local(start), end: local(end) };
}

function Field({ label, hint, children, className = '' }) {
  return (
    <label className={`block ${className}`}>
      <span className="block font-semibold mb-1">{label}</span>
      {children}
      {hint && <span className="block text-xs text-muted mt-1">{hint}</span>}
    </label>
  );
}

function Section({ title, children }) {
  return (
    <fieldset className="enter grid gap-3 sm:grid-cols-2 border-t border-line pt-4">
      <legend className="text-lg font-bold pr-3">{title}</legend>
      {children}
    </fieldset>
  );
}

function NewEngagement({ onCreate }) {
  const { toast } = useToast();
  const [form, setForm] = useState(() => ({
    clientName: '', name: '', contactName: '', contactEmail: '', include: '', exclude: '',
    ...defaultWindow(), allowedIntensity: 'safe-active', signedBy: '', reference: '',
  }));
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (key) => (e) => { setForm((f) => ({ ...f, [key]: e.target.value })); setError(null); };

  const submit = async (e) => {
    e.preventDefault();
    if (form.clientName.trim().length < 2 || form.name.trim().length < 2) return setError('Client and engagement name need at least 2 characters.');
    if (!lines(form.include).length) return setError('Add at least one in-scope asset.');
    if (!form.start || !form.end || new Date(form.end) <= new Date(form.start)) return setError('The testing window must end after it starts.');
    setBusy(true);
    try {
      const created = await onCreate({
        name: form.name.trim(),
        clientName: form.clientName.trim(),
        clientContact: { name: form.contactName.trim(), email: form.contactEmail.trim(), phone: '' },
        scope: { include: lines(form.include), exclude: lines(form.exclude) },
        testingWindow: {
          start: new Date(form.start).toISOString(),
          end: new Date(form.end).toISOString(),
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        },
        allowedIntensity: form.allowedIntensity,
        authorization: { signedBy: form.signedBy.trim(), reference: form.reference.trim() },
      });
      toast('success', 'Engagement created. Upload the signed letter to start testing.');
      navigate(`/engagements/${created.id}`);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
    return undefined;
  };

  return (
    <form onSubmit={submit} className="panel p-5 sm:p-6 space-y-5 max-w-3xl" noValidate>
      <div>
        <h1 className="text-3xl font-extrabold gradient-text w-fit">New engagement</h1>
        <p className="text-muted">Copy these details from the client’s authorization.</p>
      </div>

      <Section title="Client">
        <Field label="Client name"><input className="field" value={form.clientName} onChange={set('clientName')} maxLength={200} autoFocus /></Field>
        <Field label="Engagement name"><input className="field" value={form.name} onChange={set('name')} placeholder="Q4 web application test" maxLength={200} /></Field>
        <Field label="Contact person (optional)"><input className="field" value={form.contactName} onChange={set('contactName')} maxLength={200} /></Field>
        <Field label="Contact email (optional)"><input className="field" type="email" value={form.contactEmail} onChange={set('contactEmail')} maxLength={320} /></Field>
      </Section>

      <Section title="Scope">
        <Field label="In scope" hint="One per line: a domain, wildcard, URL prefix or CIDR range.">
          <textarea className="field font-mono !text-xs" rows={5} value={form.include} onChange={set('include')} placeholder={'*.client.com\nhttps://app.client.com/api/\n10.20.0.0/16'} spellCheck="false" />
        </Field>
        <Field label="Never test (optional)" hint="Wins over anything listed as in scope.">
          <textarea className="field font-mono !text-xs" rows={5} value={form.exclude} onChange={set('exclude')} placeholder="payments.client.com" spellCheck="false" />
        </Field>
      </Section>

      <Section title="Limits">
        <Field label="Window opens"><input className="field" type="datetime-local" value={form.start} onChange={set('start')} /></Field>
        <Field label="Window closes"><input className="field" type="datetime-local" value={form.end} onChange={set('end')} /></Field>
        <Field label="Highest intensity allowed" hint={INTENSITY[form.allowedIntensity].hint} className="sm:col-span-2">
          <select className="field" value={form.allowedIntensity} onChange={set('allowedIntensity')}>
            {['passive', 'safe-active', 'intrusive'].map((key) => <option key={key} value={key}>{INTENSITY[key].label}</option>)}
          </select>
        </Field>
      </Section>

      <Section title="Authorization">
        <Field label="Signed by (optional)"><input className="field" value={form.signedBy} onChange={set('signedBy')} maxLength={200} /></Field>
        <Field label="Reference number (optional)"><input className="field" value={form.reference} onChange={set('reference')} maxLength={200} /></Field>
      </Section>

      {error && <p role="alert" className="text-critical font-semibold">{error}</p>}
      <div className="flex gap-2">
        <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Creating…' : 'Create engagement'}</button>
        <a href="#/engagements" className="btn btn-secondary">Discard</a>
      </div>
    </form>
  );
}

function EngagementDetail({ engagement, engagements, now }) {
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const [closing, setClosing] = useState(false);
  const state = readiness(engagement, now);
  const letter = engagement.authorization || {};
  const contact = engagement.clientContact || {};

  const run = async (work, success) => {
    setBusy(true);
    try {
      await work();
      if (success) toast('success', success);
    } catch (e) {
      toast('error', e.message);
    } finally {
      setBusy(false);
      setClosing(false);
    }
  };

  const upload = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) run(() => engagements.uploadAuthorization(engagement.id, file), 'Authorization letter saved.');
  };

  const downloadLetter = () => run(async () => saveBlob(await fetchBlob(`/engagements/${engagement.id}/authorization`), letter.fileName || 'authorization.pdf'));

  return (
    <article className="space-y-4 max-w-3xl stagger">
      <header className="flex items-start gap-3 flex-wrap">
        <div className="flex-1 min-w-[14rem]">
          <h1 className="text-3xl font-extrabold gradient-text w-fit">{engagement.clientName}</h1>
          <p className="text-muted">{engagement.name} <span className={`font-semibold ${TONE[state.key]}`}>({state.label.toLowerCase()})</span></p>
        </div>
        {state.ready && <a href="#/scans/new" className="btn btn-primary"><Icon name="plus" />New scan</a>}
      </header>

      <section className="panel p-5">
        <AuthorizationStrip engagement={engagement} now={now} />
      </section>

      <section className="panel p-5">
        <h2 className="text-lg font-bold mb-1">Authorization letter</h2>
        {engagement.authorized ? (
          <>
            <p className="break-all">{letter.fileName}</p>
            <p className="text-muted">
              Uploaded {formatDateTime(letter.uploadedAt)}
              {letter.signedBy ? `, signed by ${letter.signedBy}` : ''}
              {letter.reference ? `, reference ${letter.reference}` : ''}
            </p>
          </>
        ) : (
          <p className="text-muted">Scanning stays locked until the signed PDF is uploaded (10 MB at most).</p>
        )}
        <div className="flex gap-2 mt-3 flex-wrap">
          {engagement.authorized && <button type="button" className="btn btn-secondary" disabled={busy} onClick={downloadLetter}><Icon name="download" />Download</button>}
          {engagement.status === 'active' && (
            <label className={`btn cursor-pointer focus-within:outline focus-within:outline-2 focus-within:outline-accent ${engagement.authorized ? 'btn-quiet' : 'btn-primary'}`}>
              <Icon name="upload" />{busy ? 'Uploading…' : engagement.authorized ? 'Replace letter' : 'Upload signed letter'}
              <input type="file" accept="application/pdf" className="sr-only" onChange={upload} disabled={busy} />
            </label>
          )}
        </div>
      </section>

      {(contact.name || contact.email) && (
        <section className="panel p-5">
          <h2 className="text-lg font-bold mb-1">Client contact</h2>
          <p>{contact.name}</p>
          {contact.email && <a className="link" href={`mailto:${contact.email}`}>{contact.email}</a>}
        </section>
      )}

      {engagement.status === 'active' && (
        <button type="button" className="btn btn-danger" onClick={() => setClosing(true)}>Close engagement</button>
      )}
      {closing && (
        <ConfirmDialog
          title="Close this engagement?"
          body={`No more scans can run for ${engagement.clientName}, and the engagement can’t be reopened. Past results stay available.`}
          confirmLabel="Close engagement"
          cancelLabel="Keep it open"
          danger
          busy={busy}
          onConfirm={() => run(() => engagements.close(engagement.id), 'Engagement closed.')}
          onClose={() => setClosing(false)}
        />
      )}
    </article>
  );
}

export default function EngagementPanel({ param, engagements }) {
  const now = useNow();
  const { data, loading, error } = engagements;
  const isNew = param === 'new' || (!loading && !error && data.length === 0);
  const selected = isNew ? null : data.find((e) => e.id === param) || data[0];

  return (
    <div className="grid gap-5 wide:grid-cols-[19rem_minmax(0,1fr)] items-start">
      {!isNew && <a href="#/engagements/new" className="btn btn-primary w-full wide:hidden"><Icon name="plus" />New engagement</a>}
      <div className="space-y-3 order-last wide:order-1">
        <a href="#/engagements/new" className="btn btn-primary w-full !hidden wide:!inline-flex"><Icon name="plus" />New engagement</a>
        <nav className="panel overflow-hidden" aria-label="Engagements">
          {loading && <div className="p-3"><div className="skeleton h-12" /></div>}
          {error && <p className="p-4 text-critical">{error.message}</p>}
          {!loading && !error && !data.length && <p className="p-4 text-muted">No engagements yet.</p>}
          <ul className="stagger divide-y divide-line overflow-x-hidden">
            {data.map((e) => {
              const state = readiness(e, now);
              const current = selected?.id === e.id;
              return (
                <li key={e.id}>
                  <a href={`#/engagements/${e.id}`} aria-current={current ? 'true' : undefined} className="list-row">
                    <span className="block font-semibold truncate">{e.clientName}</span>
                    <span className="block text-xs text-muted truncate">{e.name}</span>
                    <span className={`block text-xs font-bold mt-0.5 ${TONE[state.key]}`}>{state.label}</span>
                  </a>
                </li>
              );
            })}
          </ul>
        </nav>
      </div>
      <div className="wide:order-2 min-w-0">
        {isNew && <NewEngagement onCreate={engagements.create} />}
        {selected && <EngagementDetail key={selected.id} engagement={selected} engagements={engagements} now={now} />}
        {loading && !isNew && <div className="skeleton h-64" />}
      </div>
    </div>
  );
}
