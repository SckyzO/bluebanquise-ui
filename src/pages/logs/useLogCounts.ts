import type { LogCounts } from '../../data/logLevels';
import type { LogCountQuery } from '../../data/logQuery';
import { useSource } from '../../data/source';
import { usePolledQuery, type PolledAnswer } from '../../data/usePolledQuery';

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
 */
export function useLogCounts(q: LogCountQuery, paused: boolean): PolledAnswer<LogCounts> {
  const source = useSource();
  const { host, only, group, rack, unit, contains, windowMs } = q;
  return usePolledQuery(
    `log-counts/${JSON.stringify([host, only, group, rack, unit, contains])}`,
    windowMs,
    paused,
    null,
    ({ signal }) => source.countLogs(q, signal),
    () => null,
    refreshOf(windowMs)
  );
}
