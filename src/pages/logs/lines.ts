import type { LogLine as ViewerLine } from '@sckyzo/cosmos-react';
import type { LogLine } from '../../data/model';
import { hostFilter } from '../logql';
import { LOKI_LEVELS, toViewerLevel } from './levels';

/** Lines the log view keeps: the memory of the page is bounded, whatever the stream does. */
export const MAX_LINES = 400;

export interface LogFilters {
  host: string;
  group: string;
  unit: string;
  /** Loki `level` labels to show; every level of `LOKI_LEVELS` is no filter on levels. */
  levels: ReadonlySet<string>;
  contains: string;
}

/** The viewer's line: the host is its source, the unit leads the message, both are also fields. */
export function toViewerLine(l: LogLine): ViewerLine {
  return {
    id: l.id,
    time: l.ts,
    level: toViewerLevel(l.level),
    source: l.host ?? undefined,
    message: l.unit === null ? l.text : `${l.unit}: ${l.text}`,
    fields: {
      ...(l.host !== null && { host: l.host }),
      ...(l.unit !== null && { unit: l.unit }),
      ...(l.level !== null && { level: l.level }),
    },
  };
}

/**
 * The lines to draw: those of the filters, the newest `MAX_LINES`. `pausedAt` is the time the
 * view was paused, null while it is live: the lines after it are not drawn, but counted in `fresh`.
 */
export function selectLines(
  logs: LogLine[],
  groupOf: ReadonlyMap<string, string>,
  filters: LogFilters,
  pausedAt: number | null
): { lines: LogLine[]; fresh: number } {
  const host = hostFilter(filters.host);
  const needle = filters.contains.toLowerCase();
  const allLevels = LOKI_LEVELS.every((l) => filters.levels.has(l));
  const lines: LogLine[] = [];
  let fresh = 0;
  for (const l of logs) {
    if (!allLevels && !(l.level !== null && filters.levels.has(l.level))) continue;
    if (host !== null && !(l.host !== null && host.matches(l.host))) continue;
    if (filters.group !== '' && (l.host === null || groupOf.get(l.host) !== filters.group))
      continue;
    if (filters.unit !== '' && l.unit !== filters.unit) continue;
    if (needle !== '' && !l.text.toLowerCase().includes(needle)) continue;
    if (pausedAt !== null && l.ts > pausedAt) fresh += 1;
    else lines.push(l);
  }
  return { lines: lines.slice(-MAX_LINES), fresh };
}
