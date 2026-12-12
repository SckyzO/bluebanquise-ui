// Loki log lines.
import type { LogLine } from '../model';
import type { LokiQueryResponse, LokiTailMessage } from '../wire';

export const streamKey = (stream: Record<string, string>) =>
  Object.keys(stream)
    .sort()
    .map((label) => `${label}=${stream[label]}`)
    .join(',');

type LokiStreams = { stream: Record<string, string>; values: [string, string][] }[];

/**
 * Every line of every stream, oldest first. The id is the stream, the time and the text: Loki
 * keeps one entry per time and text in a stream, so it is unique, and it does not depend on the
 * order of the answer.
 */
function linesOf(streams: LokiStreams): LogLine[] {
  const entries: { ns: bigint; line: LogLine }[] = [];
  for (const { stream, values } of streams) {
    const key = streamKey(stream);
    for (const [ns, text] of values) {
      const nanoseconds = BigInt(ns);
      entries.push({
        ns: nanoseconds,
        line: {
          id: `${key}|${ns}|${text}`,
          ts: Number(nanoseconds / 1_000_000n),
          host: stream.host ?? null,
          unit: stream.unit ?? null,
          level: stream.level ?? null,
          text,
        },
      });
    }
  }
  entries.sort((x, y) => {
    if (x.ns !== y.ns) return x.ns < y.ns ? -1 : 1;
    return x.line.id < y.line.id ? -1 : x.line.id > y.line.id ? 1 : 0;
  });
  return entries.map((entry) => entry.line);
}

/** The lines of a `query_range` answer. */
export const fromLoki = (r: LokiQueryResponse): LogLine[] => linesOf(r.data.result);

/** The lines of one tail message, with the ids `fromLoki` gives. `dropped_entries` are ignored. */
export const fromLokiTail = (m: LokiTailMessage): LogLine[] => linesOf(m.streams);
