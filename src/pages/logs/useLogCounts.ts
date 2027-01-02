import type { LogCounts } from '../../data/logLevels';
import type { LogCountQuery } from '../../data/logQuery';
import { useSource } from '../../data/source';
import { usePolledQuery, type PolledAnswer } from '../../data/usePolledQuery';

const REFRESH_MS = 30_000;

/**
 * How many lines of each level Loki has for these filters, asked every 30 s: the lines followed do
 * not change it. The levels chosen are no part of the question, so choosing one asks nothing.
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
    REFRESH_MS
  );
}
