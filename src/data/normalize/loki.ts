// Loki log lines.
import type { LogLine } from '../model';
import type { LokiQueryResponse } from '../wire';

export const streamKey = (stream: Record<string, string>) =>
  Object.keys(stream)
    .sort()
    .map((label) => `${label}=${stream[label]}`)
    .join(',');

/**
 * Every line of every stream, oldest first. The id is the stream, the time and the text: Loki
 * keeps one entry per time and text in a stream, so it is unique, and it does not depend on the
 * order of the answer.
 */
export function fromLoki(r: LokiQueryResponse): LogLine[] {
  const entries: { ns: bigint; line: LogLine }[] = [];
  for (const { stream, values } of r.data.result) {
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
