import CountUp from './CountUp';

const R = 52;
const CIRCUMFERENCE = 2 * Math.PI * R;
const ARC = CIRCUMFERENCE * 0.75;

/** 270° score dial that draws itself while the number counts up. */
export default function Gauge({ value, tone = 'accent' }) {
  const length = (Math.min(100, Math.max(0, value)) / 100) * ARC;
  const ring = { fill: 'none', strokeWidth: 10, strokeLinecap: 'round' };
  return (
    <div className="relative w-36 h-36 shrink-0">
      <svg viewBox="0 0 128 128" className="w-full h-full rotate-[135deg]" aria-hidden="true">
        <circle cx="64" cy="64" r={R} {...ring} stroke="rgb(var(--line))" strokeDasharray={`${ARC} ${CIRCUMFERENCE}`} />
        {length > 0 && (
          <circle
            cx="64" cy="64" r={R} {...ring}
            stroke={`rgb(var(--${tone}))`}
            strokeDasharray={`${length} ${CIRCUMFERENCE}`}
            style={{ '--len': `${length}px`, animation: 'gauge-draw 1.3s cubic-bezier(0.2, 0.8, 0.2, 1)', filter: `drop-shadow(0 0 6px rgb(var(--${tone}) / 0.8))` }}
          />
        )}
      </svg>
      <div className="absolute inset-0 grid place-content-center text-center">
        <CountUp value={value} className="font-display font-extrabold text-3xl leading-none" />
        <span className="text-xs text-muted">of 100</span>
      </div>
    </div>
  );
}
