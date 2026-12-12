import { windowLabel } from './chartWindow';

/**
 * The time axis of a sparkline, which has none: how far back its first point goes, and now. Hidden
 * from screen readers, as the sparkline's own label says the window.
 */
export function SparkAxis({ points }: { points: { t: number }[] }) {
  const start = windowLabel(points);
  if (start === null) return null;
  return (
    <div
      aria-hidden
      className="text-2xs mt-1 flex justify-between text-(--color-text-secondary) tabular-nums"
    >
      <span>{start}</span>
      <span>now</span>
    </div>
  );
}
