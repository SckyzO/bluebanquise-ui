import { Tooltip } from '@sckyzo/cosmos-react';
import { Info } from 'lucide-react';
import { useDirector } from '../app/directorContext';
import { formatAxis, useTimeZone } from '../app/time';

const DAY_MS = 86_400_000;

/**
 * A chart that reaches back before the run of the demo draws a generated past there: this icon
 * says so. Only the simulator has a run to speak of, so without the Director there is none.
 * `start` is where the chart's window begins.
 */
export function HistoryNote({ start }: { start: number | null }) {
  const director = useDirector();
  const timeZone = useTimeZone();
  if (director === null || start === null) return null;
  const runStart = director.runStart();
  if (start >= runStart) return null;
  const text = `Before ${formatAxis(runStart, DAY_MS, timeZone)}: generated history (demo)`;
  return (
    <Tooltip content={text}>
      <span
        role="img"
        aria-label={text}
        tabIndex={0}
        className="inline-flex text-(--color-text-secondary)"
      >
        <Info size={16} aria-hidden />
      </span>
    </Tooltip>
  );
}
