// Loki log lines.
import type { LogsConfig } from '../../config';
import { logLevelOf, type LogCounts } from '../logLevels';
import type { LogLine } from '../model';
import type { LokiCountResponse, LokiQueryResponse } from '../wire';

export const streamKey = (stream: Record<string, string>) =>
  Object.keys(stream)
    .sort()
    .map((label) => `${label}=${stream[label]}`)
    .join(',');

/**
 * The text of a Loki line, without the one line feed that can end it: Alloy keeps the one that ends
 * rsyslog's message.
 */
export const lineText = (raw: string): string => (raw.endsWith('\n') ? raw.slice(0, -1) : raw);

/**
 * The counts by level of `query_range` answers, added up: several for a long list of hosts. A site
 * can write one level in several names, `err` and `crit`. The newest point of an answer counts: a
 * level that has none there has no line left. Lines that all have no known level are refused: the
 * site names its levels in a way that BBUI does not read, and zero errors would be false.
 */
export function countsFromLoki(
  answers: readonly LokiCountResponse[],
  labels: LogsConfig['labels']
): LogCounts {
  const counts: LogCounts = { error: 0, warning: 0, info: 0 };
  let known = 0;
  let unknown = 0;
  for (const { data } of answers) {
    const newest = Math.max(...data.result.map(({ values }) => values.at(-1)![0]));
    for (const { metric, values } of data.result) {
      const [at, text] = values.at(-1)!;
      const n = Number(text);
      if (!Number.isInteger(n)) throw new Error(`A count of lines that is no whole number: ${n}`);
      if (at !== newest) continue;
      const level = logLevelOf(metric[labels.level] ?? '');
      if (level === null) unknown += n;
      else {
        counts[level] += n;
        known += n;
      }
    }
  }
  if (known === 0 && unknown > 0) throw new Error(`${unknown} lines, none of a known level`);
  return counts;
}

/**
 * The lines of a `query_range` answer, oldest first. The id is the stream, the time and the raw text:
 * Loki keeps one entry per time and text in a stream, so it is unique, and it does not depend on
 * the order of the answer.
 */
export function fromLoki(r: LokiQueryResponse, labels: LogsConfig['labels']): LogLine[] {
  const entries: { ns: bigint; line: LogLine }[] = [];
  for (const { stream, values } of r.data.result) {
    const level = stream[labels.level];
    const key = streamKey(stream);
    for (const [ns, raw] of values) {
      const nanoseconds = BigInt(ns);
      entries.push({
        ns: nanoseconds,
        line: {
          id: `${key}|${ns}|${raw}`,
          ts: Number(nanoseconds / 1_000_000n),
          host: stream[labels.host] ?? null,
          unit: stream[labels.unit] ?? null,
          level: level === undefined ? null : logLevelOf(level),
          text: lineText(raw),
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
