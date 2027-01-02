// Loki: the log lines of the world, as `query_range` gives them.
import type { LogLine } from '../../data/model';
import type { LokiCountResponse, LokiQueryResponse } from '../../data/wire';
import type { SimLog } from '../world';

type Streams = LokiQueryResponse['data']['result'];

/** One stream per host, unit and level, labelled as a site ships them, the lines in the order given. */
function streamsOf(logs: readonly SimLog[]): Streams {
  const streams = new Map<string, Streams[number]>();
  for (const l of logs) {
    const key = `${l.host}|${l.unit}|${l.level}`;
    let stream = streams.get(key);
    if (stream === undefined) {
      stream = { stream: { job: 'syslog', host: l.host, app: l.unit, level: l.level }, values: [] };
      streams.set(key, stream);
    }
    stream.values.push([`${l.ts}000000`, l.text]);
  }
  return [...streams.values()];
}

/** Loki `query_range` over the given lines. */
export function lokiQueryRange(logs: readonly SimLog[]): LokiQueryResponse {
  return { status: 'success', data: { resultType: 'streams', result: streamsOf(logs) } };
}

/** Loki `query_range` of the count by level of the given lines, at `now`. */
export function lokiCounts(lines: readonly LogLine[], now: number): LokiCountResponse {
  const counts = new Map<string, number>();
  for (const { level } of lines) {
    if (level !== null) counts.set(level, (counts.get(level) ?? 0) + 1);
  }
  const result = [...counts].map(([level, n]) => ({
    metric: { level },
    values: [[now / 1000, String(n)]] as [number, string][],
  }));
  return { status: 'success', data: { resultType: 'matrix', result } };
}
