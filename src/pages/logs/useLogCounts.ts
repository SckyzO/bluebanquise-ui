import { useState } from 'react';
import type { LogCounts } from '../../data/logLevels';
import type { LogCountQuery } from '../../data/logQuery';
import { ReadError } from '../../data/readError';
import { useSource } from '../../data/source';
import { usePolledQuery, type PolledAnswer } from '../../data/usePolledQuery';

/** The longest range whose lines are counted for the whole cluster. */
export const COUNTED_MS = 3_600_000;
/** How long Loki may take to count them: the lines that are followed wait meanwhile. */
export const COUNT_LIMIT_MS = 2_000;

const DAY_MS = 24 * 3_600_000;
/**
 * Loki reads every line of the window, and its followed lines and the jobs of Slurm wait meanwhile:
 * seldom for a long window, which also leaves it time after a count that it could not give.
 */
const refreshOf = (windowMs: number) => (windowMs > DAY_MS ? 300_000 : 30_000);

/**
 * How many lines of each level Loki has for these filters, asked again every 30 s, or 5 minutes past
 * a day: the lines followed do not change it. The levels chosen are no part of the question, so
 * choosing one asks nothing. Paused, it is asked once, and a count that fails then gives no number
 * until the page goes again.
 *
 * Undefined where nothing is counted: with no `q`, and for a question that took Loki more than
 * `limitMs`, which is not asked again before another one, or the next visit of the page.
 */
export function useLogCounts(
  q: LogCountQuery | null,
  paused: boolean,
  limitMs?: number
): PolledAnswer<LogCounts> | undefined {
  const source = useSource();
  const [tooSlow, setTooSlow] = useState<string | null>(null);
  const windowMs = q?.windowMs ?? 0;
  const question =
    q && JSON.stringify([q.host, q.only, q.group, q.rack, q.unit, q.contains, windowMs]);
  const asked = question === tooSlow ? null : q;
  // Another question: this one may be asked again after it.
  if (question !== null && tooSlow !== null && question !== tooSlow) setTooSlow(null);
  const counts = usePolledQuery(
    asked && `log-counts/${question}`,
    windowMs,
    paused,
    null,
    ({ signal }) =>
      source.countLogs(asked!, signal, limitMs).catch((e: unknown) => {
        const isLate = limitMs !== undefined && e instanceof ReadError && e.late;
        if (isLate && !signal.aborted) setTooSlow(question);
        throw e;
      }),
    () => null,
    refreshOf(windowMs)
  );
  return asked === null ? undefined : counts;
}
