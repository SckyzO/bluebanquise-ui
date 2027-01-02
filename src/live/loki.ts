// Loki, for operators alone: the lines a page asks for or follows, and the names of the units.
import type { Hidden } from '../app/hidden';
import type { LogsConfig } from '../config';
import { auditQuery, countOf, logQueries, selectorText, type HostsOf } from '../data/logql';
import { LOG_QUERY_LIMIT, type LogQuery } from '../data/logQuery';
import type { LogLine } from '../data/model';
import { countsFromLoki, fromLoki } from '../data/normalize/loki';
import { holds, type AuditAnswer } from '../data/normalize/parts';
import { ReadError } from '../data/readError';
import type { DataSource } from '../data/source';
import type { LokiCountResponse, LokiLabelValues, LokiQueryResponse } from '../data/wire';
import { asOperator } from './asOperator';
import { isLabelValues, readable, resultOf } from './checks';
import type { Clock } from './clock';
import { endsWith } from './endsWith';
import type { Gate } from './gate';
import type { HttpReader } from './http';
import { createLokiDown } from './lokiDown';
import { createOverlap, duration, LATEST_MS, type Gap } from './overlap';
import { createPoller, RETRY_MS } from './poller';

const NAME = 'Loki';
const UNITS_WINDOW_MS = 7 * 24 * 3_600_000;
/** The programs of a site hardly change. */
const UNITS_KEPT_MS = 600_000;
const TAIL_PERIOD_MS = 5_000;
const DAY_MS = 24 * 3_600_000;
/** How often the packs' actions are read. */
export const AUDIT_PERIOD_MS = 30_000;

type Streams = LokiQueryResponse['data']['result'];

/** The packs' actions of the last 24 h, as read for one login. */
type Day = {
  role: AbortSignal;
  /** When the last question left, on the browser's clock. */
  askedAt: number;
  /** The same of the last one that was answered: the next goes on from there. Null before it. */
  answeredAt: number | null;
  /** The newest `LOG_QUERY_LIMIT`, newest first, each in a stream of its own. */
  lines: { id: string; ts: number; ns: bigint; stream: Streams[number] }[];
  /** The time of the oldest line kept when others were left out: Loki may have some, older. */
  holeAt: number;
};

export function createLoki({
  http,
  gate,
  clock,
  now,
  basePath,
  logs,
  hostsOf,
  hidden,
  configured,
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
  /** Whether the site has Loki: without it nothing is sent. */
  configured: boolean;
  /** Aborted for as long as the login is not an operator's. */
  operator(): AbortSignal;
}): {
  query(q: LogQuery, signal: AbortSignal): Promise<LogLine[]>;
  /** The lines of each level over the window of the query. */
  count: DataSource['countLogs'];
  units(signal: AbortSignal): Promise<string[]>;
  /** For a viewer, for good once the login is no longer an operator's, and without Loki: nothing. */
  tail: DataSource['tailLogs'];
  /** What the packs wrote of their actions in the last 24 h: the lines kept, with the new ones. */
  audit(signal: AbortSignal): Promise<AuditAnswer>;
} {
  const api = `${basePath}relay/loki/loki/api/v1/`;
  const isStreams = readable(resultOf('streams'), (r: LokiQueryResponse) =>
    fromLoki(r, logs.labels)
  );
  const isCount = readable(resultOf('matrix'), (r: LokiCountResponse) =>
    countsFromLoki([r], logs.labels)
  );
  /** The last names of the units, and when they came. */
  let kept: { names: string[]; at: number } | null = null;
  let day: Day | null = null;
  const down = createLokiDown(clock, AUDIT_PERIOD_MS);
  // Either way: the browser's clock can be set back.
  const freshUnits = () =>
    kept !== null && Math.abs(clock.now() - kept.at) < UNITS_KEPT_MS ? kept.names : null;

  /** Runs `ask` until `left` ends it, or a login that is no longer an operator's. */
  async function forOperator<T>(
    left: AbortSignal,
    ask: (signal: AbortSignal) => Promise<T>
  ): Promise<T> {
    if (!configured) throw new ReadError('absent', 'Loki is not configured on this site.');
    return asOperator(operator(), NAME, ask, left);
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

  /**
   * Runs questions that may take Loki `limitMs` in all, each from its turn on. The one that goes
   * past it is given up, as late: Loki then stops its work.
   */
  const within = (limitMs: number) => {
    let leftMs = limitMs;
    return async <T>(signal: AbortSignal, question: (signal: AbortSignal) => Promise<T>) => {
      const late = new AbortController();
      const leftAt = clock.now();
      const cancel = clock.after(Math.max(0, leftMs), () => {
        const message = `${NAME} took more than ${limitMs / 1000} seconds.`;
        late.abort(new ReadError('down', message, { late: true }));
      });
      try {
        return await endsWith([signal, late.signal], question);
      } finally {
        cancel();
        leftMs -= clock.now() - leftAt;
      }
    };
  };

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

  const isOfToday = ({ ts }: { ts: number }) => ts >= now() - DAY_MS;

  /**
   * The day to go on from, for a question that leaves now. A new one, which asks for the 24 h again,
   * where the kept lines cannot be joined to what comes: with none of today, for another login, or
   * once the clock was set back.
   */
  function dayNow(): Day {
    const role = operator();
    const goesOn =
      day !== null && day.role === role && day.askedAt <= clock.now() && day.lines.some(isOfToday);
    if (day === null || !goesOn) {
      // Nothing may read again after it, and the lines are an operator's.
      if (day?.role !== role) role.addEventListener('abort', () => (day = null), { once: true });
      day = { role, askedAt: 0, answeredAt: null, lines: [], holeAt: -Infinity };
    }
    day.askedAt = clock.now();
    return day;
  }

  return {
    audit: (left) =>
      forOperator(left, async (signal) => {
        // The day is chosen when the turn comes, which can be long after.
        const { from, askedAt, result } = await gate(
          signal,
          async () => {
            const from = dayNow();
            const { askedAt, answeredAt } = from;
            // Always as far as after an outage: one can fall between two questions, and nothing would
            // say so.
            const reachMs = answeredAt === null ? DAY_MS : askedAt - answeredAt + LATEST_MS;
            const params = {
              query: auditQuery(logs),
              since: duration(Math.min(reachMs, DAY_MS)),
              limit: String(LOG_QUERY_LIMIT),
            };
            const { data } = await down.note(signal, () =>
              ask('query_range', params, isStreams, signal)
            );
            return { from, askedAt, result: data.result };
          },
          { first: true }
        );
        const lines = result.flatMap(({ stream, values }) =>
          values.map((value) => {
            const one = { stream, values: [value] };
            const [{ id, ts }] = linesOf([one]) as [LogLine];
            return { id, ts, ns: BigInt(value[0]), stream: one };
          })
        );
        from.answeredAt = askedAt;
        const known = new Set(from.lines.map(({ id }) => id));
        const all = [...from.lines, ...lines.filter(({ id }) => !known.has(id))].sort((a, b) =>
          a.ns === b.ns ? 0 : a.ns < b.ns ? 1 : -1
        );
        // As a page that opens now: with a full answer these are its lines, and no hole is among
        // them.
        const newest = all.slice(0, LOG_QUERY_LIMIT);
        if (lines.length >= LOG_QUERY_LIMIT || all.length > LOG_QUERY_LIMIT) {
          from.holeAt = newest.at(-1)!.ts;
        }
        from.lines = newest.filter(isOfToday);
        return {
          lines: {
            status: 'success',
            data: { resultType: 'streams', result: from.lines.map(({ stream }) => stream) },
          },
          more: isOfToday({ ts: from.holeAt }),
        };
      }),

    query: (q, left) =>
      forOperator(left, async (signal) => {
        const { run, error } = logQueries(q, logs, hostsOf);
        if (error !== null) throw new Error(error.text);
        const params = {
          // Up to now by Loki's own clock: the browser's may be wrong.
          since: duration(q.windowMs),
          limit: String(q.limit),
          ...(q.oldest && { direction: 'forward' }),
        };
        const result: Streams = [];
        // One after the other: Loki has one connection, which it shares with slurmrestd.
        for (const query of run) result.push(...(await askLines(query, () => params, signal)));
        const lines = linesOf(result);
        return q.oldest ? lines.slice(0, q.limit) : lines.slice(-q.limit);
      }),

    count: (q, left, limitMs) =>
      forOperator(left, async (signal) => {
        const { run, error } = logQueries({ ...q, levels: [] }, logs, hostsOf);
        if (error !== null) throw new Error(error.text);
        const answers: LokiCountResponse[] = [];
        const inTime = limitMs === undefined ? null : within(limitMs);
        for (const query of run) {
          const params = {
            query: countOf(query, logs, duration(q.windowMs)),
            // One range as long as the window, up to now by Loki's own clock.
            since: '1s',
            step: '1s',
          };
          const question = (mine: AbortSignal) => ask('query_range', params, isCount, mine);
          answers.push(
            await gate(signal, () => (inTime ? inTime(signal, question) : question(signal)))
          );
        }
        return countsFromLoki(answers, logs.labels);
      }),

    units: (left) =>
      forOperator(
        left,
        async (signal) =>
          freshUnits() ??
          gate(signal, async () => {
            // Another page may have asked while this one waited for its turn.
            const names = freshUnits();
            if (names !== null) return names;
            const { data = [] } = await ask<LokiLabelValues>(
              `label/${logs.labels.unit}/values`,
              { query: selectorText(logs), since: duration(UNITS_WINDOW_MS) },
              isLabelValues,
              signal
            );
            kept = { names: [...data].sort(), at: clock.now() };
            return kept.names;
          })
      ),

    tail(q, { onLines, onError, onMissing }) {
      const role = operator();
      if (role.aborted || !configured) return () => {};
      const overlap = createOverlap(clock);
      const startedAt = clock.now();
      /** Until when the lines of the outage told last could come. */
      let toldUntil = -Infinity;
      let ended = false;
      /** What the page was told last. */
      let said: string | null = null;
      const say = (message: string | null) => {
        if (message === said) return;
        said = message;
        onError(message);
      };
      /**
       * An outage from before the call: the lines that reached Loki after the query of the page had
       * read it are in neither. Told once they have all come, so that reading again has them.
       */
      const missedBefore = (): Gap | null => {
        const last = down.last();
        if (last === null || startedAt < last.failedAt || startedAt >= last.lateUntil) return null;
        if (clock.now() < last.lateUntil || last.lateUntil <= toldUntil) return null;
        toldUntil = last.lateUntil;
        return last;
      };
      const miss = (gap: Gap | null) => {
        if (gap === null || ended) return;
        // The page's query went back that far. Told in the site's time, as the lines are.
        const from = Math.max(gap.from, startedAt - q.windowMs);
        const ahead = now() - clock.now();
        if (from < gap.to) onMissing?.({ from: from + ahead, to: gap.to + ahead });
      };
      /**
       * How many rounds in a row failed while the tab was shown. The poller's own count begins again
       * after three minutes, as if nobody had asked: here a round can wait that long for its turn.
       */
      let failures = 0;

      const poller = createPoller({
        async read(signal) {
          // With an `error` there is no query to run, and the page says why by itself.
          const { run } = logQueries(q, logs, hostsOf);
          const round = overlap.round();
          const paramsNow = () => ({ since: round.since(), limit: String(LOG_QUERY_LIMIT) });
          const parts: Streams[] = [];
          for (const query of run) {
            const part = await askLines(query, paramsNow, signal);
            round.answered(linesOf(part));
            parts.push(part);
          }
          return { round, parts };
        },
        periodMs: TAIL_PERIOD_MS,
        // Every 5 s is for lines that come, not for a Loki that is down.
        failingMs: RETRY_MS,
        clock,
        now,
        changed() {
          const { data, failure } = poller.part();
          failures = failure === null ? 0 : failures + 1;
          if (failure !== null) {
            if (holds(failure) || failures > 1) say(failure.message);
            overlap.failed();
            return;
          }
          if (data === null) return;
          say(null);
          // Nothing was asked: the next round goes back over this one.
          if (data.parts.length === 0) return;
          const { added, more, missed } = data.round.end();
          const lines = linesOf(data.parts.flat()).filter(({ id }) => added.has(id));
          // Who listens may have left within that call.
          if ((lines.length > 0 || more) && !ended) onLines(lines, more);
          miss(missed);
          miss(missedBefore());
        },
      });

      const run = () => {
        if (!hidden.now()) return poller.start();
        poller.stop();
        failures = 0;
      };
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
