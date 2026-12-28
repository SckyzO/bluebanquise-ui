import { JOURNAL_DAY_MS } from '../../data/hostJournal';
import type { LogQuery } from '../../data/logQuery';
import type { LogLine } from '../../data/model';
import { useSource } from '../../data/source';
import { usePolledQuery, type PolledAnswer } from '../../data/usePolledQuery';

const SHOWN = 5;
const REFRESH_MS = 30_000;

/** How far back the oldest line of a host is looked for. */
const WEEK_MS = 7 * JOURNAL_DAY_MS;

/**
 * The warnings and errors of a host in the last 24 h, the five newest, oldest first. With none,
 * `oldest` is the oldest line of the host that Loki has over a week, null when it has none: what
 * says whether "in the last 24 h" can be claimed.
 */
export type HostLogs = { lines: LogLine[]; oldest: LogLine | null };

/** What the Logs card of a host shows, asked every 30 s. */
export function useHostLogs(host: string): PolledAnswer<HostLogs> {
  const source = useSource();
  return usePolledQuery(
    `host-logs/${host}`,
    JOURNAL_DAY_MS,
    false,
    null,
    async ({ signal }) => {
      const all: LogQuery = {
        host: '',
        only: host,
        group: '',
        unit: '',
        levels: [],
        contains: '',
        windowMs: JOURNAL_DAY_MS,
        limit: SHOWN,
      };
      const lines = await source.queryLogs({ ...all, levels: ['error', 'warning'] }, signal);
      if (lines.length > 0) return { lines, oldest: null };
      const [oldest = null] = await source.queryLogs(
        { ...all, windowMs: WEEK_MS, limit: 1, oldest: true },
        signal
      );
      return { lines, oldest };
    },
    () => null,
    REFRESH_MS
  );
}
