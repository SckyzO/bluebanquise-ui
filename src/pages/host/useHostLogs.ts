import { JOURNAL_DAY_MS } from '../../data/hostJournal';
import type { LogLevel } from '../../data/logLevels';
import { linesOfHost } from '../../data/logQuery';
import type { LogLine } from '../../data/model';
import { useSource } from '../../data/source';
import { usePolledQuery, type PolledAnswer } from '../../data/usePolledQuery';

/** More than the card is high for on a tall screen: it scrolls. */
const SHOWN = 50;
const REFRESH_MS = 30_000;

/** How far back the oldest line of a host is looked for. */
const WEEK_MS = 7 * JOURNAL_DAY_MS;

/**
 * The last lines of a host in the last 24 h, oldest first. With none, `oldest` is the oldest line
 * that Loki has of the host over a week, whatever its level, null when it has none: what says
 * whether "in the last 24 h" can be claimed. Looked for by its level, a line that is not there would
 * have Loki read the whole week each time.
 */
export type HostLogs = { lines: LogLine[]; oldest: LogLine | null };

/** What the Logs card of a host shows, asked every 30 s. No level in `levels` is every line. */
export function useHostLogs(host: string, levels: LogLevel[]): PolledAnswer<HostLogs> {
  const source = useSource();
  return usePolledQuery(
    `host-logs/${host}/${levels.join()}`,
    JOURNAL_DAY_MS,
    false,
    null,
    async ({ signal }) => {
      const ofHost = linesOfHost(host);
      const lines = await source.queryLogs(
        { ...ofHost, levels, windowMs: JOURNAL_DAY_MS, limit: SHOWN },
        signal
      );
      if (lines.length > 0) return { lines, oldest: null };
      const [oldest = null] = await source.queryLogs(
        { ...ofHost, levels: [], windowMs: WEEK_MS, limit: 1, oldest: true },
        signal
      );
      return { lines, oldest };
    },
    () => null,
    REFRESH_MS
  );
}
