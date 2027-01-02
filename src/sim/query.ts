// The log queries of the simulator: what `queryLogs`, `countLogs` and `tailLogs` answer from the world's lines.
// Pure: `now` is given, only index.ts reads the clock.
import { DEFAULT_CONFIG } from '../config';
import type { LogCounts } from '../data/logLevels';
import { countsFromLoki, fromLoki } from '../data/normalize/loki';
import type { LogLine } from '../data/model';
import {
  compileLogQuery,
  type LogCountQuery,
  type LogFilter,
  type LogQuery,
  type Place,
} from '../data/logQuery';
import { lokiCounts, lokiQueryRange } from './serialize/loki';
import type { SimLog } from './world';

/** The simulator ships its lines with the default labels, whatever config.json names. */
const read = (logs: readonly SimLog[]): LogLine[] =>
  fromLoki(lokiQueryRange(logs), DEFAULT_CONFIG.logs.labels);

/** The lines that match over `[now - windowMs, now]`, oldest first. */
function linesIn(
  logs: readonly SimLog[],
  q: LogFilter & { windowMs: number },
  placeOf: ReadonlyMap<string, Place>,
  now: number
): LogLine[] {
  const inWindow = logs.filter((l) => l.ts >= now - q.windowMs && l.ts <= now);
  return read(inWindow).filter(compileLogQuery(q, placeOf));
}

/**
 * Loki `query_range` over `[now - windowMs, now]`: the newest `limit` lines that match, or the
 * oldest, oldest first. A window longer than what the world keeps gives what there is.
 */
export function queryLines(
  logs: readonly SimLog[],
  q: LogQuery,
  placeOf: ReadonlyMap<string, Place>,
  now: number
): LogLine[] {
  const found = linesIn(logs, q, placeOf, now);
  return q.oldest === true
    ? found.slice(0, q.limit)
    : found.slice(Math.max(0, found.length - q.limit));
}

/** How many lines of each level match over the window. */
export function countLines(
  logs: readonly SimLog[],
  q: LogCountQuery,
  placeOf: ReadonlyMap<string, Place>,
  now: number
): LogCounts {
  const found = linesIn(logs, { ...q, levels: [] }, placeOf, now);
  return countsFromLoki([lokiCounts(found, now)], DEFAULT_CONFIG.logs.labels);
}

/** Of the lines that just arrived, those that match, oldest first. */
export function tailLines(fresh: readonly SimLog[], matches: (l: LogLine) => boolean): LogLine[] {
  return fresh.length === 0 ? [] : read(fresh).filter(matches);
}

/** The values of the label of the unit in the lines held, sorted. */
export const unitsOf = (logs: readonly SimLog[]): string[] =>
  [...new Set(logs.map((l) => l.unit))].sort();
