const STATE = { open: 'text-ok', closed: 'text-muted', filtered: 'text-medium', unknown: 'text-muted' };

function certificate(tls) {
  if (!tls?.present) return null;
  if (tls.daysRemaining != null && tls.daysRemaining < 0) return { text: 'Certificate expired', tone: 'text-critical' };
  if (tls.selfSigned) return { text: 'Self-signed certificate', tone: 'text-high' };
  if (tls.daysRemaining != null && tls.daysRemaining < 30) return { text: `Expires in ${tls.daysRemaining} days`, tone: 'text-medium' };
  return { text: 'TLS', tone: 'text-ok' };
}

function Details({ service }) {
  const { tls } = service;
  const rows = [
    ['Server header', service.server],
    ['TLS protocol', tls?.present && tls.protocol],
    ['Cipher', tls?.present && tls.cipher],
    ['Certificate issuer', tls?.present && tls.issuer],
    ['Banner', service.banner],
  ].filter(([, value]) => value);
  if (!rows.length) return null;
  return (
    <details>
      <summary className="cursor-pointer link w-fit">Details</summary>
      <dl className="mt-1 space-y-1">
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt className="text-xs text-muted">{label}</dt>
            <dd className="font-mono text-xs whitespace-pre-wrap break-all">{value}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}

export default function ServicesList({ services = [] }) {
  if (!services.length) return <p className="py-6 text-center text-muted">No services were discovered.</p>;
  const sorted = [...services].sort((a, b) => (a.state === 'open' ? 0 : 1) - (b.state === 'open' ? 0 : 1) || a.port - b.port);

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left">
        <caption className="sr-only">Network services found on the target</caption>
        <thead className="text-xs text-muted">
          <tr className="border-b border-line">
            {['Port', 'State', 'Service', 'Product and version', 'Security'].map((h) => <th key={h} scope="col" className="py-2 pr-4 font-semibold">{h}</th>)}
          </tr>
        </thead>
        <tbody className="divide-y divide-line align-top [&>tr:hover]:bg-accent/10">
          {sorted.map((s) => {
            const cert = certificate(s.tls);
            return (
              <tr key={`${s.protocol}-${s.port}`}>
                <td className="py-2.5 pr-4 font-mono font-bold whitespace-nowrap">{s.port}<span className="text-muted font-normal">/{s.protocol}</span></td>
                <td className={`py-2.5 pr-4 font-semibold ${STATE[s.state]}`}>{s.state}</td>
                <td className="py-2.5 pr-4">{s.name}<Details service={s} /></td>
                <td className="py-2.5 pr-4">{[s.product, s.version].filter(Boolean).join(' ') || <span className="text-muted">Not identified</span>}</td>
                <td className={`py-2.5 font-semibold ${cert?.tone || 'text-muted'}`}>{cert?.text || 'No TLS seen'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
