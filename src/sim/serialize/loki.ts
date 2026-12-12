// Loki: the log lines of the world, as `query_range` and `tail` give them.
import type { LokiQueryResponse, LokiTailMessage } from '../../data/wire';
import type { SimLog, World } from '../world';

type Streams = LokiQueryResponse['data']['result'];

/** One stream per host, unit and level, the lines in the order given. */
function streamsOf(logs: readonly SimLog[]): Streams {
  const streams = new Map<string, Streams[number]>();
  for (const l of logs) {
    const key = `${l.host}|${l.unit}|${l.level}`;
    let stream = streams.get(key);
    if (stream === undefined) {
      stream = { stream: { host: l.host, unit: l.unit, level: l.level }, values: [] };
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

/** Loki `query_range` over every line of the world. */
export const lokiLogs = (w: World): LokiQueryResponse => lokiQueryRange(w.logs);

/** One message of Loki `tail` with the given lines; the simulator never drops entries. */
export function lokiTail(logs: readonly SimLog[]): LokiTailMessage {
  return { streams: streamsOf(logs), dropped_entries: [] };
}
