import { SEVERITY } from '../../lib/format';

// Distance from the centre says how bad it is: critical sits in the middle.
const RING = { critical: 0.2, high: 0.38, medium: 0.56, low: 0.72, info: 0.86 };
const PERIOD = 4;

function place(finding, index) {
  const angle = (index * 137.5 + 38) % 360; // golden angle keeps blips from stacking
  const radians = (angle * Math.PI) / 180;
  const radius = (RING[finding.severity] ?? 0.86) * 50;
  return { angle, left: 50 + radius * Math.sin(radians), top: 50 - radius * Math.cos(radians) };
}

/** A radar. With `findings`, each blip is a real finding and a button that opens it. */
export default function Radar({ findings = [], onPick, tone = 'accent', className = '', children }) {
  return (
    <div className={`radar ${className}`} style={{ '--tone': `var(--${tone})`, '--period': `${PERIOD}s` }}>
      <div className="radar-face"><div className="radar-sweep" /></div>
      <svg viewBox="-100 -100 200 200" aria-hidden="true">
        <g fill="none" stroke="currentColor">
          {[24, 46, 68, 88].map((r) => <circle key={r} r={r} strokeOpacity="0.28" strokeWidth="0.7" />)}
          <circle r="98" strokeOpacity="0.7" strokeWidth="1" />
          <circle r="94" strokeOpacity="0.55" strokeWidth="4" strokeDasharray="1 11.3" />
          <path d="M-98 0H98M0 -98V98" strokeOpacity="0.2" strokeWidth="0.7" />
        </g>
      </svg>
      {findings.map((finding, index) => {
        const { angle, left, top } = place(finding, index);
        return (
          <button
            key={finding.fingerprint}
            type="button"
            className={`blip ${SEVERITY[finding.severity]?.text || 'text-info'}`}
            style={{ left: `${left}%`, top: `${top}%` }}
            onClick={() => onPick?.(finding)}
            aria-label={`Open ${finding.severity} finding: ${finding.title}`}
            title={finding.title}
          >
            <span style={{ animationDelay: `${(angle / 360) * PERIOD - PERIOD}s` }} />
          </button>
        );
      })}
      {children && <div className="absolute inset-0 grid place-content-center text-center pointer-events-none px-6">{children}</div>}
    </div>
  );
}
