import { useEffect } from 'react';
import { createScan, useScan, useScanHistory } from '../features/scans/hooks';
import ScanForm from '../features/scans/components/ScanForm';
import ScanHistoryList from '../features/scans/components/ScanHistoryList';
import ScanDetail from '../features/scans/components/ScanDetail';
import CountUp from '../components/fx/CountUp';
import Icon from '../components/ui/Icon';
import { useToast } from '../components/ui/Toast';
import { navigate, redirect } from '../lib/router';
import { TERMINAL, scanId } from '../lib/format';
import { readiness } from '../lib/engagement';
import { useNow } from '../features/scans/components/AuthorizationStrip';

/** Mission overview: four live numbers from the data already on screen. */
function Overview({ scans, engagements }) {
  const now = useNow();
  const stats = [
    { label: 'Recent scans', value: scans.length, icon: 'radar', tone: 'text-accent', href: '#/scans/new' },
    { label: 'Running now', value: scans.filter((s) => !TERMINAL.has(s.status)).length, icon: 'pulse', tone: 'text-accent2', live: true },
    { label: 'Critical risk', value: scans.filter((s) => s.report?.riskBand === 'Critical').length, icon: 'alert', tone: 'text-critical' },
    { label: 'Ready to test', value: engagements.filter((e) => readiness(e, now).ready).length, icon: 'shield', tone: 'text-ok', href: '#/engagements' },
  ];
  return (
    <ul className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5 stagger">
      {stats.map((stat) => {
        const running = stat.live && stat.value > 0 ? scans.find((s) => !TERMINAL.has(s.status)) : null;
        const href = running ? `#/scans/${scanId(running)}` : stat.href;
        const Tag = href ? 'a' : 'div';
        return (
          <li key={stat.label}>
            <Tag href={href} className="panel tilt flex items-center gap-3.5 px-4 py-3.5 h-full">
              <span className={`grid place-items-center w-11 h-11 shrink-0 rounded-xl bg-current/10 border border-current ${stat.tone}`}>
                <Icon name={stat.icon} className={`w-6 h-6 ${running ? 'animate-pulse' : ''}`} />
              </span>
              <span className="min-w-0">
                <CountUp value={stat.value} className="block font-display text-2xl font-extrabold leading-tight" />
                <span className="block text-xs text-muted">{stat.label}</span>
              </span>
            </Tag>
          </li>
        );
      })}
    </ul>
  );
}

export default function Dashboard({ param, engagements, checks, stopped }) {
  const { toast } = useToast();
  const history = useScanHistory();
  const isNew = param === 'new';
  const selectedId = isNew ? null : param;
  const latestId = scanId(history.data[0]);
  const scan = useScan(selectedId);
  const { refetch } = history;

  // With nothing chosen, open the latest scan and pin it in the URL, so a newer one can't swap it out.
  useEffect(() => {
    if (!param && latestId) redirect(`/scans/${latestId}`);
  }, [param, latestId]);

  useEffect(() => {
    if (TERMINAL.has(scan.data?.status)) refetch();
  }, [scan.data?.status, refetch]);

  const start = async (input) => {
    const result = await createScan(input);
    toast('success', `Scan started for ${result.host || result.target}.`);
    await refetch();
    navigate(`/scans/${result.id}`);
  };

  const showForm = isNew || (!param && !history.loading && !latestId);

  return (
    <>
    {!history.loading && history.data.length > 0 && <Overview scans={history.data} engagements={engagements.data} />}
    <div className="grid gap-5 wide:grid-cols-[19rem_minmax(0,1fr)] items-start">
      {!isNew && <a href="#/scans/new" className="btn btn-primary w-full wide:hidden"><Icon name="plus" />New scan</a>}
      <div className="space-y-3 wide:sticky wide:top-[5.5rem] order-last wide:order-1">
        <a href="#/scans/new" className="btn btn-primary w-full !hidden wide:!inline-flex"><Icon name="plus" />New scan</a>
        <ScanHistoryList items={history.data} loading={history.loading} error={history.error} selectedId={selectedId} onRetry={refetch} />
      </div>

      <div className="min-w-0 wide:order-2">
        {showForm && (
          <ScanForm engagements={engagements.data} loadingEngagements={engagements.loading} stopped={stopped} onSubmit={start} />
        )}
        {!showForm && scan.data && (
          <ScanDetail
            key={selectedId}
            scan={scan.data}
            engagement={engagements.data.find((e) => e.id === scan.data.engagementId)}
            checks={checks}
            onChanged={async () => { await scan.refresh(); refetch(); }}
          />
        )}
        {!showForm && !scan.data && scan.error && (
          <div className="panel p-6">
            <h1 className="text-xl font-bold mb-1">Couldn’t open this scan</h1>
            <p className="text-muted mb-4">{scan.error}</p>
            <button type="button" className="btn btn-secondary" onClick={scan.refresh}><Icon name="retry" />Try again</button>
          </div>
        )}
        {!showForm && !scan.data && !scan.error && <div className="space-y-3" aria-label="Loading scan"><div className="skeleton h-36" /><div className="skeleton h-64" /></div>}
      </div>
    </div>
    </>
  );
}
