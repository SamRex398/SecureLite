import Icon from '../../../components/ui/Icon';

const STATUS = {
  issues_found: { label: 'Found issues', icon: 'alert', tone: 'text-high', order: 0 },
  error: { label: 'Errored', icon: 'alert', tone: 'text-critical', order: 1 },
  timeout: { label: 'Timed out', icon: 'alert', tone: 'text-medium', order: 2 },
  blocked: { label: 'Blocked by scope', icon: 'cross', tone: 'text-medium', order: 3 },
  passed: { label: 'Passed', icon: 'check', tone: 'text-ok', order: 4 },
  resumed: { label: 'Resumed', icon: 'check', tone: 'text-ok', order: 5 },
  skipped: { label: 'Skipped', icon: 'dash', tone: 'text-muted', order: 6 },
  not_applicable: { label: 'Not applicable', icon: 'dash', tone: 'text-muted', order: 7 },
};

export default function ChecksList({ results = {}, checks }) {
  const rows = Object.entries(results)
    .map(([id, result]) => ({ id, status: STATUS[result.status] || STATUS.not_applicable, name: checks[id]?.name || id }))
    .sort((a, b) => a.status.order - b.status.order || a.name.localeCompare(b.name));

  if (!rows.length) return <p className="py-6 text-center text-muted">No checks ran.</p>;

  return (
    <ul className="divide-y divide-line stagger">
      {rows.map((row) => (
        <li key={row.id} className="flex items-center gap-3 py-2.5 flex-wrap">
          <Icon name={row.status.icon} className={`w-5 h-5 ${row.status.tone}`} />
          <span className="flex-1 min-w-[12rem]">{row.name}</span>
          <span className={`font-semibold ${row.status.tone}`}>{row.status.label}</span>
        </li>
      ))}
    </ul>
  );
}
