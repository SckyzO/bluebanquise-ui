// Loki, for operators alone: the lines a page asks for, and the names of the units.
import { LoginRefused } from '../app/session';
import type { LogsConfig } from '../config';
import { logQueries, selectorText, type HostsOf } from '../data/logql';
import type { LogQuery } from '../data/logQuery';
import type { LogLine } from '../data/model';
import { fromLoki } from '../data/normalize/loki';
import { notForViewers } from '../data/readError';
import type { LokiLabelValues, LokiQueryResponse } from '../data/wire';
import { isLabelValues, readable, resultOf } from './checks';
import type { Clock } from './clock';
import { endsWith } from './endsWith';
import type { Gate } from './gate';
import type { HttpReader } from './http';

const NAME = 'Loki';
const UNITS_WINDOW_MS = 7 * 24 * 3_600_000;
/** The programs of a site hardly change. */
const UNITS_KEPT_MS = 600_000;

/** Up to now by Loki's own clock: the browser's may be wrong. */
const since = (ms: number) => `${Math.ceil(ms / 1000)}s`;

export function createLoki({
  http,
  gate,
  clock,
  basePath,
  logs,
  hostsOf,
  operator,
}: {
  http: HttpReader;
  /** Where each question waits for its turn. */
  gate: Gate;
  clock: Clock;
  basePath: string;
  logs: LogsConfig;
  hostsOf: HostsOf;
  /** Aborted for as long as the login is not an operator's. */
  operator(): AbortSignal;
}): {
  query(q: LogQuery, signal: AbortSignal): Promise<LogLine[]>;
  units(signal: AbortSignal): Promise<string[]>;
} {
  const api = `${basePath}relay/loki/loki/api/v1/`;
  const isStreams = readable(resultOf('streams'), (r: LokiQueryResponse) =>
    fromLoki(r, logs.labels)
  );
  /** The last names of the units, and when they came. */
  let kept: { names: string[]; at: number } | null = null;
  // Either way: the browser's clock can be set back.
  const freshUnits = () =>
    kept !== null && Math.abs(clock.now() - kept.at) < UNITS_KEPT_MS ? kept.names : null;

  /** Runs `ask` until `left` ends it, or a login that is no longer an operator's. */
  async function asOperator<T>(
    left: AbortSignal,
    ask: (signal: AbortSignal) => Promise<T>
  ): Promise<T> {
    const role = operator();
    try {
      return await endsWith([role, left], ask);
    } catch (error) {
      const isViewer = role.aborted && !(role.reason instanceof LoginRefused);
      throw isViewer ? notForViewers(NAME) : error;
    }
  }

  /** One question, whose turn has come. */
  const ask = <T>(
    path: string,
    params: Record<string, string>,
    check: (body: unknown) => body is T,
    signal: AbortSignal
  ) =>
    http.json(NAME, `${api}${path}?${new URLSearchParams(params)}`, check, signal, {
      plainErrors: true,
    });

  return {
    query: (q, left) =>
      asOperator(left, async (signal) => {
        const { run, error } = logQueries(q, logs, hostsOf);
        if (error !== null) throw new Error(error);
        const params = {
          since: since(q.windowMs),
          limit: String(q.limit),
          ...(q.oldest && { direction: 'forward' }),
        };
        const result: LokiQueryResponse['data']['result'] = [];
        // One after the other: Loki has one connection.
        for (const query of run) {
          const answer = await gate(signal, () =>
            ask('query_range', { query, ...params }, isStreams, signal)
          );
          result.push(...answer.data.result);
        }
        // Read together: a line has its time in ms alone, and Loki's nanoseconds order them.
        const lines = fromLoki(
          { status: 'success', data: { resultType: 'streams', result } },
          logs.labels
        );
        return q.oldest ? lines.slice(0, q.limit) : lines.slice(-q.limit);
      }),

    units: (left) =>
      asOperator(
        left,
        async (signal) =>
          freshUnits() ??
          gate(signal, async () => {
            // Another page may have asked while this one waited for its turn.
            const names = freshUnits();
            if (names !== null) return names;
            const { data = [] } = await ask<LokiLabelValues>(
              `label/${logs.labels.unit}/values`,
              { query: selectorText(logs), since: since(UNITS_WINDOW_MS) },
              isLabelValues,
              signal
            );
            kept = { names: [...data].sort(), at: clock.now() };
            return kept.names;
          })
      ),
  };
}
