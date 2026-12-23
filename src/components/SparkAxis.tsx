import { formatAxis, useTimeZone, zoneSuffix } from '../app/time';
import { windowLabel } from './chartWindow';

const DAY_MS = 86_400_000;

/**
 * The time axis of a sparkline, which has none: how far back its first point goes, and now. A
 * chart that is paused, or could not be refreshed, is not at "now": `pausedAt`, the instant it
 * stopped at, takes its place. Hidden from screen readers, as the sparkline's own label says the
 * window.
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
        {pausedAt === null
          ? 'now'
          : `${formatAxis(pausedAt, DAY_MS, timeZone)}${zoneSuffix(timeZone)}`}
      </span>
    </div>
  );
}
