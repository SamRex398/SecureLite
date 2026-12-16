import { useCountUp } from '../../lib/motion';

export default function CountUp({ value, className = '' }) {
  const shown = useCountUp(value);
  // Screen readers get the real number, not the animation frames.
  return (
    <span className={`tabular-nums ${className}`}>
      <span aria-hidden="true">{shown}</span>
      <span className="sr-only">{value}</span>
    </span>
  );
}
