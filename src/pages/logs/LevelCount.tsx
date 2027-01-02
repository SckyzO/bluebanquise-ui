import { Badge, type BadgeProps } from '@sckyzo/cosmos-react';
import { countText, shortCountText } from '../../data/clusterSize';
import type { LogCounts, LogLevel } from '../../data/logLevels';
import type { PolledAnswer } from '../../data/usePolledQuery';

const INTENTS = { error: 'danger', warning: 'warning', info: 'info' } as const;

/**
 * How many lines of a level there are, in its button, whether the level is on or off. Gray at zero,
 * "…" while Loki counts for a new question, and nothing when it does not answer: no number would
 * then be true.
 */
export function LevelCount({
  level,
  counts: { value, error },
}: {
  level: LogLevel;
  counts: PolledAnswer<LogCounts>;
}) {
  if (error !== null) return null;
  const n = value?.[level];
  const look: Pick<BadgeProps, 'intent' | 'appearance'> = n
    ? { intent: INTENTS[level], appearance: 'solid' }
    : { intent: 'neutral' };
  return (
    <>
      <span aria-hidden className="-me-1 inline-flex">
        <Badge size="sm" {...look} className="min-w-5 justify-center tabular-nums">
          {n === undefined ? '…' : shortCountText(n)}
        </Badge>
      </span>
      <span className="sr-only">
        {n === undefined ? ', counting' : `, ${countText(n)} line${n === 1 ? '' : 's'}`}
      </span>
    </>
  );
}
