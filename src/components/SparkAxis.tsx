import { formatAxis, useTimeZone, zoneSuffix } from '../app/time';
import { windowLabel } from './chartWindow';

/**
 * The time axis of a sparkline, which has none: how far back its first point goes, and now. A
 * paused chart is not at "now": `pausedAt`, the instant it froze at, takes its place. Hidden from
 * screen readers, as the sparkline's own label says the window.
 */
export function SparkAxis({
  points,
  pausedAt = null,
}: {
  points: { t: number }[];
  pausedAt?: number | null;
}) {
  const timeZone = useTimeZone();
  const start = windowLabel(points);
  if (start === null) return null;
  return (
    <div
      aria-hidden
      className="text-2xs mt-1 flex justify-between text-(--color-text-secondary) tabular-nums"
    >
      <span>{start}</span>
      <span>
        {pausedAt === null ? 'now' : `${formatAxis(pausedAt, 0, timeZone)}${zoneSuffix(timeZone)}`}
      </span>
    </div>
  );
}
