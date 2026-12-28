// Loki, for operators alone: the lines a page asks for or follows, and the names of the units.
import type { Hidden } from '../app/hidden';
import { LoginRefused } from '../app/session';
import type { LogsConfig } from '../config';
import { logQueries, selectorText, type HostsOf } from '../data/logql';
import { LOG_QUERY_LIMIT, type LogQuery } from '../data/logQuery';
import type { LogLine } from '../data/model';
import { fromLoki } from '../data/normalize/loki';
import { holds } from '../data/normalize/parts';
import { notForViewers } from '../data/readError';
import type { DataSource } from '../data/source';
import type { LokiLabelValues, LokiQueryResponse } from '../data/wire';
import { isLabelValues, readable, resultOf } from './checks';
import type { Clock } from './clock';
import { endsWith } from './endsWith';
import type { Gate } from './gate';
import type { HttpReader } from './http';
import { createOverlap, OVERLAP_MS } from './overlap';
import { createPoller, RETRY_MS } from './poller';

const NAME = 'Loki';
const UNITS_WINDOW_MS = 7 * 24 * 3_600_000;
/** The programs of a site hardly change. */
const UNITS_KEPT_MS = 600_000;
const TAIL_PERIOD_MS = 5_000;

type Streams = LokiQueryResponse['data']['result'];

/** Up to now by Loki's own clock: the browser's may be wrong. */
const since = (ms: number) => `${Math.ceil(ms / 1000)}s`;

export function createLoki({
  http,
  gate,
  clock,
  now,
  basePath,
  logs,
  hostsOf,
  hidden,
  operator,
}: {
  http: HttpReader;
  /** Where each question waits for its turn. */
  gate: Gate;
  clock: Clock;
  /** The site's time. */
  now(): number;
  basePath: string;
  logs: LogsConfig;
  hostsOf: HostsOf;
  hidden: Hidden;
  /** Aborted for as long as the login is not an operator's. */
  operator(): AbortSignal;
}): {
  query(q: LogQuery, signal: AbortSignal): Promise<LogLine[]>;
  units(signal: AbortSignal): Promise<string[]>;
  /** For a viewer, and for good once the login is no longer an operator's: nothing. */
  tail: DataSource['tailLogs'];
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

  /** `paramsNow` is read when the turn comes: a `since` counts from there. */
  const askLines = async (
    query: string,
    paramsNow: () => Record<string, string>,
    signal: AbortSignal
  ) => {
    const answer = await gate(signal, () =>
      ask('query_range', { query, ...paramsNow() }, isStreams, signal)
    );
    return answer.data.result;
  };

  /** Read together: a line has its time in ms alone, and Loki's nanoseconds order them. */
  const linesOf = (result: Streams) =>
    fromLoki({ status: 'success', data: { resultType: 'streams', result } }, logs.labels);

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
        const result: Streams = [];
        // One after the other: Loki has one connection.
        for (const query of run) result.push(...(await askLines(query, () => params, signal)));
        const lines = linesOf(result);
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

    tail(q, { onLines, onError }) {
      const role = operator();
      if (role.aborted) return () => {};
      const calledAt = clock.now();
      const overlap = createOverlap();
      const paramsNow = () => {
        const start = overlap.start();
        const sinceCall = Math.max(0, clock.now() - calledAt);
        return {
          ...(start === null ? { since: since(sinceCall + OVERLAP_MS) } : { start }),
          limit: String(LOG_QUERY_LIMIT),
        };
      };
      let ended = false;
      /** What the page was told last. */
      let said: string | null = null;
      const say = (message: string | null) => {
        if (message === said) return;
        said = message;
        onError(message);
      };

      const poller = createPoller({
        async read(signal) {
          // With an `error` there is no query to run, and the page says why by itself.
          const { run } = logQueries(q, logs, hostsOf);
          const result: Streams = [];
          let more = false;
          const startedAt = clock.now();
          for (const query of run) {
            const part = await askLines(query, paramsNow, signal);
            result.push(...part);
            more ||= part.reduce((n, { values }) => n + values.length, 0) >= LOG_QUERY_LIMIT;
          }
          const apartMs = run.length > 1 ? Math.max(0, clock.now() - startedAt) : 0;
          return { lines: linesOf(result), more, apartMs };
        },
        periodMs: TAIL_PERIOD_MS,
        // Every 5 s is for lines that come, not for a Loki that is down.
        failingMs: RETRY_MS,
        clock,
        now,
        changed() {
          const { data, failure } = poller.part();
          if (holds(failure)) say(failure.message);
          if (failure !== null || data === null) return;
          const lines = overlap.fresh(data.lines, data.apartMs);
          say(null);
          // Who listens may have left within that call.
          if (lines.length > 0 && !ended) onLines(lines, data.more);
        },
      });

      const run = () => (hidden.now() ? poller.stop() : poller.start());
      const cancelFirst = clock.after(TAIL_PERIOD_MS, run);
      const unwatch = hidden.subscribe(run);
      const end = () => {
        ended = true;
        cancelFirst();
        unwatch();
        role.removeEventListener('abort', end);
        poller.stop();
      };
      role.addEventListener('abort', end);
      return end;
    },
  };
}
