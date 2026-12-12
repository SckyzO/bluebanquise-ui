// The log queries of the simulator: what `queryLogs` and `tailLogs` answer from the world's lines.
// Pure: `now` is given, only index.ts reads the clock.
import { fromLoki, fromLokiTail } from '../data/normalize/loki';
import type { LogLine } from '../data/model';
import { compileLogQuery, type LogQuery } from '../data/logQuery';
import { lokiQueryRange, lokiTail } from './serialize/loki';
import type { SimLog } from './world';

/**
 * Loki `query_range` over `[now - windowMs, now]`: the newest `limit` lines that match, oldest
 * first. A window longer than what the world keeps gives what there is.
 */
export function queryLines(
  logs: readonly SimLog[],
  q: LogQuery,
  groupOf: ReadonlyMap<string, string>,
  now: number
): LogLine[] {
  const matches = compileLogQuery(q, groupOf);
  const inWindow = logs.filter((l) => l.ts >= now - q.windowMs && l.ts <= now);
  const found = fromLoki(lokiQueryRange(inWindow)).filter(matches);
  return found.slice(Math.max(0, found.length - q.limit));
}

/** The lines Loki `tail` sends once the lines up to `after` are sent: those newer, that match. */
export function tailLines(
  logs: readonly SimLog[],
  after: number,
  matches: (l: LogLine) => boolean
): LogLine[] {
  const fresh = logs.filter((l) => l.ts > after);
  return fresh.length === 0 ? [] : fromLokiTail(lokiTail(fresh)).filter(matches);
}
