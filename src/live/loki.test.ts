import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LoginRefused } from '../app/session';
import { DEFAULT_CONFIG } from '../config';
import { URL_MAX } from '../data/logql';
import { LOG_QUERY_LIMIT, type LogCountQuery, type LogQuery } from '../data/logQuery';
import type { LogLine } from '../data/model';
import { ReadError } from '../data/readError';
import type { LokiCountResponse, LokiQueryResponse } from '../data/wire';
import { browserClock } from './clock';
import { createGate } from './gate';
import { READ_TIMEOUT_MS, type HttpReader } from './http';
import { createLoki } from './loki';

const LINES = '/bbui/relay/loki/loki/api/v1/query_range';
const UNITS = '/bbui/relay/loki/loki/api/v1/label/app/values';
const SECOND = 1_000;
const MINUTE = 60_000;
const START = Date.parse('2026-12-28T10:00:00Z');
const NEVER = new AbortController().signal;
const ALL: LogQuery = {
  host: '',
  group: '',
  rack: '',
  unit: '',
  levels: [],
  contains: '',
  windowMs: 30 * MINUTE,
  limit: LOG_QUERY_LIMIT,
};
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);
/** Names of 14 characters: 400 make two questions. */
const names = (n: number) =>
  Array.from({ length: n }, (_, i) => `node-rack-${String(i + 1).padStart(4, '0')}`);

/** An answer with these lines of a host, `[nanoseconds, text]`. */
const streams = (host: string, ...values: [string, string][]): LokiQueryResponse => ({
  status: 'success',
  data: { resultType: 'streams', result: [{ stream: { job: 'syslog', host }, values }] },
});

type Asked = { path: string; query: Record<string, string> };

/**
 * Loki as `answer` plays it, for an operator; `asked` is each question that left. The site's clock is
 * `aheadMs` ahead of the browser's.
 */
function setup(
  answer: (asked: Asked) => unknown,
  hosts: readonly string[] = [],
  aheadMs = 0,
  logs = DEFAULT_CONFIG.logs
) {
  const asked: Asked[] = [];
  const http: HttpReader = {
    async json(name, url, check, signal) {
      signal.throwIfAborted();
      const [path, query] = url.split('?') as [string, string];
      const question = { path, query: Object.fromEntries(new URLSearchParams(query)) };
      asked.push(question);
      const stopped = new Promise<never>((_, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason as Error));
      });
      const body = await Promise.race([Promise.resolve(answer(question)), stopped]);
      if (!check(body)) throw new ReadError('unreadable', `${name} cannot be read.`);
      return body;
    },
  };
  let operator = new AbortController();
  const gate = createGate(1, { together: false });
  let isHidden = false;
  const tabListeners = new Set<() => void>();
  const loki = createLoki({
    http,
    gate,
    clock: browserClock,
    now: () => browserClock.now() + aheadMs,
    basePath: '/bbui/',
    logs,
    hostsOf: { group: () => hosts, rack: () => [] },
    hidden: {
      now: () => isHidden,
      subscribe(listener) {
        tabListeners.add(listener);
        return () => tabListeners.delete(listener);
      },
    },
    configured: true,
    operator: () => operator.signal,
  });
  return {
    loki,
    gate,
    asked,
    /** The login is a viewer's from now on, or is refused. */
    lose: (reason?: Error) => operator.abort(reason),
    role: () => operator.signal,
    regain: () => (operator = new AbortController()),
    hide(next: boolean) {
      isHidden = next;
      for (const listener of tabListeners) listener();
    },
  };
}
const DOWN = 'Loki does not answer.';
const down = () => Promise.reject<unknown>(new ReadError('down', DOWN));

/**
 * A Loki that holds lines, each with its time in ms, to the µs, and answers as the real one: from
 * `since` before now, up to now, the newest `limit` lines. `write` adds one, `at` its own time.
 */
function store() {
  const kept: { host: string; at: number; text: string }[] = [];
  return {
    write: (text: string, at = Date.now(), host = 'c001') => void kept.push({ host, at, text }),
    answer({ query }: Asked): LokiQueryResponse {
      const from = Date.now() - parseInt(query.since!) * SECOND;
      const found = kept
        .filter(({ host, at }) => {
          const names = /host=~"([^"]*)"/.exec(query.query!)?.[1];
          return (!names || names.split('|').includes(host)) && at >= from && at <= Date.now();
        })
        .sort((x, y) => y.at - x.at)
        .slice(0, Number(query.limit));
      const result = found.map(({ host, at, text }) => ({
        stream: { job: 'syslog', host },
        values: [[`${Math.round(at * 1000)}000`, text]] as [string, string][],
      }));
      return { status: 'success', data: { resultType: 'streams', result } };
    },
  };
}

const hang = () => new Promise<never>(() => {});

beforeEach(() => {
  vi.useFakeTimers({ now: START });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('query', () => {
  it('asks for the newest lines of the window, which ends at the time of Loki', async () => {
    const { loki, asked } = setup(() => streams('c001', ['2000000', 'b\n'], ['1000000', 'a']));
    const lines = await loki.query(ALL, NEVER);
    expect(asked).toEqual([
      { path: LINES, query: { query: '{job="syslog"}', since: '1800s', limit: '1000' } },
    ]);
    expect(lines.map(({ ts, host, text }) => [ts, host, text])).toEqual([
      [1, 'c001', 'a'],
      [2, 'c001', 'b'],
    ]);
  });

  it('asks for the oldest lines forward', async () => {
    const { loki, asked } = setup(() => streams('c001'));
    await loki.query({ ...ALL, limit: 1, oldest: true }, NEVER);
    expect(asked[0]!.query).toEqual({
      query: '{job="syslog"}',
      since: '1800s',
      limit: '1',
      direction: 'forward',
    });
  });

  describe('on a list of hosts cut in two', () => {
    const LONG = { ...ALL, group: 'fn_compute', limit: 3 };
    const hosts = names(400);
    const isFirst = ({ query }: Asked) => query.query!.includes(hosts[0]!);
    // The nanoseconds alone order the last two of each window.
    const two = (asked: Asked) =>
      isFirst(asked)
        ? streams('one', ['5000002', 'e'], ['3000000', 'c'], ['1000000', 'a'])
        : streams('two', ['5000001', 'd'], ['2000000', 'b'], ['1000001', 'a2']);

    it('gives the newest lines of both, the oldest of them first', async () => {
      const { loki, asked } = setup(two, hosts);
      const lines = await loki.query(LONG, NEVER);
      expect(lines.map((l) => l.text)).toEqual(['c', 'd', 'e']);
      expect(asked.map(isFirst)).toEqual([true, false]);
      expect(asked.map(({ query }) => query.limit)).toEqual(['3', '3']);
    });

    it('gives the oldest lines of both', async () => {
      const { loki } = setup(two, hosts);
      const lines = await loki.query({ ...LONG, oldest: true }, NEVER);
      expect(lines.map((l) => l.text)).toEqual(['a', 'a2', 'b']);
    });

    it('asks for the second part once the first has answered, and not when it fails', async () => {
      let fail = (_: Error) => {};
      const { loki, asked } = setup(() => new Promise((_, reject) => (fail = reject)), hosts);
      const asking = loki.query(LONG, NEVER);
      const ended = expect(asking).rejects.toThrow('Loki does not answer.');
      await pass(0);
      expect(asked).toHaveLength(1);
      fail(new ReadError('down', 'Loki does not answer.'));
      await ended;
      await pass(0);
      expect(asked).toHaveLength(1);
    });
  });

  it('says why a list of hosts is too long, and asks nothing', async () => {
    const { loki, asked } = setup(() => streams('c001'), names(5000));
    await expect(loki.query({ ...ALL, group: 'fn_compute' }, NEVER)).rejects.toThrow(
      'This filter names 5000 hosts, more than BBUI asks Loki for at once.'
    );
    expect(asked).toEqual([]);
  });

  it('gives no line for filters that exclude each other, and asks nothing', async () => {
    const { loki, asked } = setup(() => streams('c001'), ['c001']);
    expect(await loki.query({ ...ALL, group: 'fn_compute', host: 'g0' }, NEVER)).toEqual([]);
    expect(asked).toEqual([]);
  });

  it.each([
    ['of another type', { status: 'success', data: { resultType: 'matrix', result: [] } }],
    ['with a time that is none', streams('c001', ['now', 'a'])],
  ])('rejects an answer %s', async (_, body) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { loki } = setup(() => body);
    await expect(loki.query(ALL, NEVER)).rejects.toThrow('Loki cannot be read.');
  });

  it('lets a read that goes first leave before the questions that wait', async () => {
    const ends: (() => void)[] = [];
    const { loki, gate, asked } = setup(
      () => new Promise((resolve) => ends.push(() => resolve(streams('c001'))))
    );
    const asking = [loki.query(ALL, NEVER), loki.query({ ...ALL, unit: 'sshd' }, NEVER)];
    await pass(0);
    const seen: number[] = [];
    await Promise.all([
      gate(NEVER, () => Promise.resolve(seen.push(asked.length)), { first: true }),
      pass(0).then(() => ends[0]!()),
    ]);
    // The first question alone had left.
    expect(seen).toEqual([1]);
    await pass(0);
    expect(asked).toHaveLength(2);
    ends[1]!();
    await Promise.all(asking);
  });

  it('ends with its reader, and the next one leaves at once', async () => {
    let answer: () => unknown = hang;
    const { loki, asked } = setup(() => answer());
    const reader = new AbortController();
    const ended = expect(loki.query(ALL, reader.signal)).rejects.toThrow('left');
    await pass(0);
    answer = () => streams('c001');
    const next = loki.query(ALL, NEVER);
    await pass(0);
    expect(asked).toHaveLength(1);
    reader.abort(new Error('left'));
    await ended;
    expect(await next).toEqual([]);
  });
});

describe('count', () => {
  const WINDOW: LogCountQuery = {
    host: '',
    group: '',
    rack: '',
    unit: '',
    contains: '',
    windowMs: 30 * MINUTE,
  };
  /** An answer of Loki to a count: two points a level, the second at its own now. */
  const counted = (...levels: [string, number][]): LokiCountResponse => ({
    status: 'success',
    data: {
      resultType: 'matrix',
      result: levels.map(([level, n]) => ({
        metric: { level },
        values: [
          [1798875000, String(n + 1)],
          [1798875001, String(n)],
        ],
      })),
    },
  });

  it('asks once for every level, over one range as long as the window', async () => {
    const { loki, asked } = setup(() =>
      counted(['informational', 6000], ['err', 2], ['crit', 1], ['verbose', 9])
    );
    const query = { ...WINDOW, only: 'c017', unit: 'sshd', contains: 'a.b' };
    // Two names of one level add up, a name of no level is in none, and one with no line is zero.
    expect(await loki.count(query, NEVER)).toEqual({ error: 3, warning: 0, info: 6000 });
    expect(asked).toEqual([
      {
        path: LINES,
        query: {
          query:
            'sum by (level) (count_over_time({job="syslog", host="c017", app="sshd"} |~ "(?i)a\\\\.b"[1800s]))',
          since: '1s',
          step: '1s',
        },
      },
    ]);
  });

  it('reads the label of the level that the site has', async () => {
    const { values } = counted(['', 4]).data.result[0]!;
    const body = {
      status: 'success',
      data: {
        resultType: 'matrix',
        result: [
          { metric: { severity: 'err' }, values },
          { metric: {}, values },
        ],
      },
    };
    const { logs } = DEFAULT_CONFIG;
    const ofSite = { ...logs, labels: { ...logs.labels, level: 'severity' } };
    const { loki, asked } = setup(() => body, [], 0, ofSite);
    expect(await loki.count(WINDOW, NEVER)).toEqual({ error: 4, warning: 0, info: 0 });
    expect(asked[0]!.query.query).toMatch(/^sum by \(severity\) /);
  });

  it('gives zero to a level whose last lines have just left the window', async () => {
    const body = counted(['info', 7], ['err', 500]);
    body.data.result[1]!.values.pop();
    const { loki } = setup(() => body);
    expect(await loki.count(WINDOW, NEVER)).toEqual({ error: 0, warning: 0, info: 7 });
  });

  it('adds up the parts of a long list of hosts, each in an address that fits', async () => {
    const { loki, asked } = setup(() => counted(['info', 5]), names(400));
    const week = { ...WINDOW, group: 'fn_compute', windowMs: 7 * 24 * 60 * MINUTE };
    expect(await loki.count(week, NEVER)).toEqual({ error: 0, warning: 0, info: 10 });
    expect(asked).toHaveLength(2);
    for (const { path, query } of asked) {
      expect(`${path}?${new URLSearchParams(query)}`.length).toBeLessThanOrEqual(URL_MAX);
    }
  });

  it('gives no count when one of the parts fails', async () => {
    const { loki, asked } = setup(
      () => (asked.length === 1 ? counted(['info', 5]) : down()),
      names(400)
    );
    await expect(loki.count({ ...WINDOW, group: 'fn_compute' }, NEVER)).rejects.toThrow(DOWN);
  });

  it('asks nothing for filters that exclude each other, nor for a list that is too long', async () => {
    const { loki, asked } = setup(() => counted(), ['c001']);
    const none = { ...WINDOW, group: 'fn_compute', host: 'g0' };
    expect(await loki.count(none, NEVER)).toEqual({ error: 0, warning: 0, info: 0 });
    expect(asked).toEqual([]);
    const long = setup(() => counted(), names(5000));
    await expect(long.loki.count({ ...WINDOW, group: 'fn_compute' }, NEVER)).rejects.toThrow(
      'This filter names 5000 hosts'
    );
    expect(long.asked).toEqual([]);
  });

  it.each([
    ['with lines', streams('c001')],
    [
      'with no point',
      { ...counted(), data: { resultType: 'matrix', result: [{ metric: {}, values: [] }] } },
    ],
    ['with a count that is no number', counted(['info', NaN])],
    ['whose lines have no level that BBUI knows', counted(['3', 40], ['6', 900])],
  ])('rejects an answer %s', async (_, body) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { loki } = setup(() => body);
    await expect(loki.count(WINDOW, NEVER)).rejects.toThrow('Loki cannot be read.');
  });

  it('gives up a question that takes longer than its limit, and frees the next', async () => {
    const { loki, gate, asked } = setup(hang);
    // Another question holds Loki for longer than the limit: that wait is not the count's.
    const before = new AbortController();
    const held = gate(before.signal, () => new Promise<void>((end) => setTimeout(end, 5000)));
    const counting = loki.count(WINDOW, NEVER, 2000);
    const ended = vi.fn();
    counting.catch(ended);
    await pass(5000);
    await held;
    await pass(1999);
    expect(asked).toHaveLength(1);
    expect(ended).not.toHaveBeenCalled();
    void loki.query(ALL, NEVER).catch(() => {});
    await pass(1);
    await expect(counting).rejects.toMatchObject({ name: 'ReadError', late: true });
    expect(asked).toHaveLength(2);
  });

  it('gives its limit to all the parts of a long list of hosts together', async () => {
    const slow = () => new Promise((answer) => setTimeout(answer, 1500, counted(['info', 5])));
    const { loki, asked } = setup(slow, names(400));
    const counting = loki.count({ ...WINDOW, group: 'fn_compute' }, NEVER, 2000);
    const ended = vi.fn();
    counting.catch(ended);
    await pass(1999);
    expect(asked).toHaveLength(2);
    expect(ended).not.toHaveBeenCalled();
    await pass(1);
    await expect(counting).rejects.toMatchObject({ late: true });
  });

  it('waits for its turn, and one that is given up frees the next', async () => {
    const { loki, asked } = setup(hang);
    const left = new AbortController();
    const counting = expect(loki.count(WINDOW, left.signal)).rejects.toThrow();
    void loki.query(ALL, NEVER).catch(() => {});
    await pass(0);
    expect(asked).toHaveLength(1);
    left.abort();
    await counting;
    await pass(0);
    expect(asked.map(({ query }) => query.limit)).toEqual([undefined, '1000']);
  });
});

describe('units', () => {
  const found = { status: 'success', data: ['sshd', 'kernel'] };

  it('are those of the last seven days in the streams of the site, sorted', async () => {
    const { loki, asked } = setup(() => found);
    expect(await loki.units(NEVER)).toEqual(['kernel', 'sshd']);
    expect(asked).toEqual([{ path: UNITS, query: { query: '{job="syslog"}', since: '604800s' } }]);
  });

  it('are asked again after ten minutes', async () => {
    const { loki, asked } = setup(() => found);
    await loki.units(NEVER);
    await pass(10 * MINUTE - 1);
    expect(await loki.units(NEVER)).toEqual(['kernel', 'sshd']);
    expect(asked).toHaveLength(1);
    await pass(1);
    await loki.units(NEVER);
    expect(asked).toHaveLength(2);
  });

  it('are asked again once the clock was set back', async () => {
    const { loki, asked } = setup(() => found);
    await loki.units(NEVER);
    vi.setSystemTime(START - 10 * MINUTE);
    await loki.units(NEVER);
    expect(asked).toHaveLength(2);
  });

  it('are asked once by two pages that open together', async () => {
    const { loki, asked } = setup(() => found);
    const both = await Promise.all([loki.units(NEVER), loki.units(NEVER)]);
    expect(both).toEqual([
      ['kernel', 'sshd'],
      ['kernel', 'sshd'],
    ]);
    expect(asked).toHaveLength(1);
  });

  it('are asked by the next page when the first one leaves before the answer', async () => {
    let answer: () => unknown = hang;
    const { loki, asked } = setup(() => answer());
    const reader = new AbortController();
    const ended = expect(loki.units(reader.signal)).rejects.toThrow('left');
    const next = loki.units(NEVER);
    await pass(0);
    answer = () => found;
    reader.abort(new Error('left'));
    await ended;
    expect(await next).toEqual(['kernel', 'sshd']);
    expect(asked).toHaveLength(2);
  });

  it('are asked again at once after a failure', async () => {
    let answer = () => Promise.reject<unknown>(new ReadError('down', 'Loki does not answer.'));
    const { loki } = setup(() => answer());
    await expect(loki.units(NEVER)).rejects.toThrow('Loki does not answer.');
    answer = () => Promise.resolve(found);
    expect(await loki.units(NEVER)).toEqual(['kernel', 'sshd']);
  });

  it('are none when Loki has no value of the label, and gives no list', async () => {
    const { loki } = setup(() => ({ status: 'success' }));
    expect(await loki.units(NEVER)).toEqual([]);
  });

  it.each([{}, { status: 'success', data: 'sshd' }, { status: 'success', data: [1] }])(
    'cannot be read in %j',
    async (body) => {
      const { loki } = setup(() => body);
      await expect(loki.units(NEVER)).rejects.toThrow('Loki cannot be read.');
    }
  );
});

describe('a login that is not an operator', () => {
  const REFUSED = { kind: 'refused', message: 'Your account cannot read Loki.' };

  it('is refused with nothing sent, the names that are kept included', async () => {
    const { loki, asked, lose, regain } = setup(({ path }) =>
      path === UNITS ? { status: 'success' } : streams('c001')
    );
    await loki.units(NEVER);
    lose();
    await expect(loki.query(ALL, NEVER)).rejects.toMatchObject(REFUSED);
    await expect(loki.units(NEVER)).rejects.toMatchObject(REFUSED);
    expect(asked).toHaveLength(1);
    regain();
    expect(await loki.query(ALL, NEVER)).toEqual([]);
  });

  it('stops the question in flight and those that wait', async () => {
    const { loki, asked, lose } = setup(hang);
    const ended = [loki.query(ALL, NEVER), loki.units(NEVER)].map((asking) =>
      expect(asking).rejects.toMatchObject(REFUSED)
    );
    await pass(0);
    lose();
    await Promise.all(ended);
    expect(asked).toHaveLength(1);
  });

  it('leaves the second part of a list of hosts unasked', async () => {
    const { loki, gate, asked, lose } = setup(() => streams('c001'), names(400));
    const ended = expect(loki.query({ ...ALL, group: 'fn_compute' }, NEVER)).rejects.toMatchObject(
      REFUSED
    );
    // It goes first, between the two parts, and holds the gate.
    let release = () => {};
    const between = gate(NEVER, () => new Promise<void>((resolve) => (release = resolve)), {
      first: true,
    });
    await pass(0);
    expect(asked).toHaveLength(1);
    lose();
    await ended;
    release();
    await between;
    await pass(0);
    expect(asked).toHaveLength(1);
  });

  it('that BBUI refused says so', async () => {
    const { loki, lose } = setup(hang);
    const ended = expect(loki.query(ALL, NEVER)).rejects.toThrow(LoginRefused);
    lose(new LoginRefused('Your login is no longer accepted.'));
    await ended;
  });
});

describe('tail', () => {
  /** Follows `q` on this Loki; what the page was told, and when each question left. */
  function followed(
    answer: (asked: Asked) => unknown,
    q: LogQuery = ALL,
    hosts: string[] = [],
    aheadMs = 0
  ) {
    const at: number[] = [];
    const site = setup(
      (asked) => {
        at.push(Date.now() - START);
        return answer(asked);
      },
      hosts,
      aheadMs
    );
    const deliveries: { texts: string[]; more: boolean }[] = [];
    const errors: (string | null)[] = [];
    /** What each delivery of `onMissing` said, in ms from START, and when. */
    const missing: { at: number; from: number; to: number }[] = [];
    const follow = () =>
      site.loki.tail(q, {
        onMissing: ({ from, to }) =>
          missing.push({ at: Date.now() - START, from: from - START, to: to - START }),
        onLines: (lines: LogLine[], more) =>
          deliveries.push({ texts: lines.map((l) => l.text), more }),
        onError: (message) => errors.push(message),
      });
    const texts = () => deliveries.flatMap((d) => d.texts);
    return { ...site, at, deliveries, errors, missing, texts, follow };
  }

  it('asks 5 s after the call, then 5 s after each answer, never two at once', async () => {
    const { follow, asked, at } = followed(
      () => new Promise((resolve) => setTimeout(() => resolve(streams('c001')), 7 * SECOND))
    );
    follow();
    await pass(5 * SECOND - 1);
    expect(asked).toEqual([]);
    await pass(25 * SECOND);
    expect(at).toEqual([5 * SECOND, 17 * SECOND, 29 * SECOND]);
    expect(asked[0]).toEqual({
      path: LINES,
      query: { query: '{job="syslog"}', since: '15s', limit: '1000' },
    });
  });

  it('starts 10 s before the call, then 10 s before the last question that was answered', async () => {
    const { write, answer } = store();
    const { follow, asked, texts } = followed(answer);
    write('before', START - 11 * SECOND);
    write('just before', START - 9 * SECOND);
    follow();
    await pass(7 * SECOND);
    write('after');
    await pass(8 * SECOND);
    expect(texts()).toEqual(['just before', 'after']);
    expect(asked.map(({ query }) => query)).toEqual(
      Array(3).fill({ query: '{job="syslog"}', since: '15s', limit: '1000' })
    );
  });

  it('reaches back to the call once there is something to ask', async () => {
    const { write, answer } = store();
    const hosts = ['c001'];
    const { follow, asked, texts } = followed(
      answer,
      { ...ALL, group: 'fn_gpu', host: 'g0' },
      hosts
    );
    follow();
    await pass(6 * SECOND);
    write('early', Date.now(), 'g001');
    await pass(24 * SECOND);
    expect(asked).toEqual([]);
    hosts.push('g001');
    await pass(5 * SECOND);
    expect(asked[0]!.query.since).toBe('45s');
    expect(texts()).toEqual(['early']);
  });

  it('asks for no longer a time when no line comes for an hour, before a first one or after', async () => {
    const { write, answer } = store();
    const { follow, asked, texts } = followed(answer);
    follow();
    await pass(60 * MINUTE);
    write('a');
    await pass(60 * MINUTE);
    expect(texts()).toEqual(['a']);
    expect(asked).toHaveLength(1440);
    expect(new Set(asked.map(({ query }) => query.since))).toEqual(new Set(['15s']));
  });

  it('reaches back to the last answer over its failures', async () => {
    const { answer } = store();
    let loki: (asked: Asked) => unknown = answer;
    const { follow, asked } = followed((q) => loki(q));
    follow();
    await pass(5 * SECOND);
    loki = down;
    await pass(5 * SECOND);
    loki = down;
    await pass(5 * SECOND);
    loki = answer;
    await pass(35 * SECOND);
    // The answers at 5 s, 45 s and 50 s, the failures at 10 s and 15 s: never before the call.
    expect(asked.map(({ query }) => query.since)).toEqual(['15s', '15s', '20s', '50s', '60s']);
  });

  it.each([MINUTE, 5 * MINUTE])(
    'gives once the lines of an outage of 2 min that reach Loki %i ms after it',
    async (lateMs) => {
      const { write, answer } = store();
      let loki: (asked: Asked) => unknown = answer;
      const { follow, asked, deliveries, errors } = followed((q) => loki(q));
      follow();
      write('before');
      await pass(MINUTE);
      loki = down;
      await pass(2 * MINUTE);
      loki = answer;
      await pass(30 * SECOND);
      write('after');
      await pass(lateMs - 30 * SECOND);
      // Alloy sends what it kept.
      write('first', START + 62 * SECOND);
      write('last', START + 150 * SECOND);
      await pass(60 * MINUTE);
      expect(deliveries).toEqual([
        { texts: ['before'], more: false },
        // The first answer after four failures is cut to a quiet minute.
        { texts: [], more: true },
        { texts: ['after'], more: false },
        { texts: ['first', 'last'], more: false },
      ]);
      expect(errors).toEqual([DOWN, null]);
      expect(asked.at(-1)!.query.since).toBe('15s');
    }
  );

  it('says that lines were left out after an outage of 2 h whose last minute is quiet', async () => {
    const { write, answer } = store();
    let loki: (asked: Asked) => unknown = answer;
    const { follow, deliveries } = followed((q) => loki(q));
    follow();
    write('before');
    await pass(5 * SECOND);
    loki = down;
    await pass(MINUTE);
    write('during');
    await pass(2 * 60 * MINUTE);
    loki = answer;
    await pass(5 * MINUTE);
    expect(deliveries).toEqual([
      { texts: ['before'], more: false },
      { texts: [], more: true },
    ]);
  });

  it('gives once the lines of an outage of 25 min that Alloy sends 5 min after it', async () => {
    const { write, answer } = store();
    let loki: (asked: Asked) => unknown = answer;
    const { follow, asked, texts } = followed((q) => loki(q));
    follow();
    await pass(60 * MINUTE);
    write('before');
    await pass(5 * SECOND);
    loki = down;
    await pass(25 * MINUTE);
    loki = answer;
    await pass(5 * MINUTE);
    write('first', START + 60 * MINUTE + 6 * SECOND);
    write('last', START + 85 * MINUTE);
    await pass(60 * MINUTE);
    expect(texts()).toEqual(['before', 'first', 'last']);
    expect(asked.at(-1)!.query.since).toBe('15s');
  });

  it.each([
    { outage: '25 min', downMs: 25 * MINUTE, limit: '3 min', limitS: 180 },
    { outage: '70 min', downMs: 70 * MINUTE, limit: '1 h', limitS: 3_600 },
    { outage: '8 h', downMs: 8 * 60 * MINUTE, limit: '1 h', limitS: 3_600 },
  ])(
    'is answered again after an outage of $outage by a Loki that fails above $limit',
    async ({ downMs, limitS }) => {
      const { write, answer } = store();
      let loki: (asked: Asked) => unknown = answer;
      const { follow, asked, texts, errors } = followed((q) => loki(q));
      follow();
      await pass(2 * 60 * MINUTE);
      loki = down;
      await pass(downMs);
      const backAt = Date.now();
      const refusedAt: number[] = [];
      loki = (q) => {
        if (parseInt(q.query.since!) <= limitS) return answer(q);
        refusedAt.push(Date.now());
        return down();
      };
      await pass(MINUTE);
      const count = asked.length;
      for (let i = 0; i < 20; i++) {
        write(`line ${i}`);
        await pass(2 * MINUTE);
        expect(texts().at(-1)).toBe(`line ${i}`);
      }
      const sinces = asked.slice(count).map(({ query }) => parseInt(query.since!));
      // 1 h 15, and the time of the one question that failed before.
      expect(Math.max(...sinces)).toBeLessThanOrEqual(75 * 60 + 70);
      // It fails for the 5 min 30, and no more after them.
      expect(refusedAt.length).toBeGreaterThan(2);
      expect(Math.max(...refusedAt) - backAt).toBeLessThan(7 * MINUTE);
      expect(sinces.at(-1)).toBe(15);
      expect(errors.at(-1)).toBe(null);
    }
  );

  describe('says which lines may be missing', () => {
    /** A page that follows a Loki, whose read of the packs' actions goes on every 30 s. */
    function watched(q = ALL, aheadMs = 0) {
      const { write, answer } = store();
      let loki: (asked: Asked) => unknown = answer;
      const site = followed((asked) => loki(asked), q, [], aheadMs);
      const timer = setInterval(() => void site.loki.audit(NEVER).catch(() => {}), 30 * SECOND);
      return {
        ...site,
        write,
        fail: (failing: boolean) => (loki = failing ? down : answer),
        end: () => clearInterval(timer),
      };
    }

    it('after 2 h of an open page, at once', async () => {
      const { follow, fail, missing, end } = watched();
      follow();
      await pass(10 * MINUTE);
      fail(true);
      await pass(120 * MINUTE);
      fail(false);
      await pass(60 * MINUTE);
      end();
      expect(missing).toHaveLength(1);
      const [{ at, from, to }] = missing as [(typeof missing)[number]];
      expect(Math.abs(from - 10 * MINUTE)).toBeLessThanOrEqual(10 * SECOND);
      expect(to - 130 * MINUTE).toBeLessThanOrEqual(30 * SECOND);
      expect(at).toBe(to);
    });

    it('not after an outage of 25 min that an open page goes back over', async () => {
      const { follow, fail, missing, end } = watched();
      follow();
      await pass(10 * MINUTE);
      fail(true);
      await pass(25 * MINUTE);
      fail(false);
      await pass(60 * MINUTE);
      end();
      expect(missing).toEqual([]);
    });

    it.each([
      ['during it', -MINUTE],
      ['4 min after it', 4 * MINUTE],
    ])('once they have all come, on a page opened %s', async (_, afterMs) => {
      const { follow, fail, missing, end } = watched();
      const backMs = 25 * MINUTE;
      setTimeout(follow, backMs + afterMs);
      await pass(10 * MINUTE);
      fail(true);
      await pass(15 * MINUTE);
      fail(false);
      await pass(60 * MINUTE);
      expect(missing).toHaveLength(1);
      const { at, from, to } = missing[0]!;
      expect(at - to).toBeGreaterThanOrEqual(330 * SECOND);
      expect(at - to).toBeLessThan(345 * SECOND);
      expect(Math.abs(from - 10 * MINUTE)).toBeLessThanOrEqual(30 * SECOND);
      // Read again: they are all there.
      follow();
      await pass(60 * MINUTE);
      end();
      expect(missing).toHaveLength(1);
    });

    it('not on a page opened after they have come, nor for one failure alone', async () => {
      const { follow, fail, missing, end } = watched();
      await pass(10 * MINUTE);
      fail(true);
      await pass(2 * MINUTE);
      fail(false);
      await pass(7 * MINUTE);
      follow();
      await pass(20 * MINUTE + 10 * SECOND);
      fail(true);
      await pass(25 * SECOND);
      fail(false);
      follow();
      await pass(20 * MINUTE);
      end();
      expect(missing).toEqual([]);
    });

    it('by the clock of the site, as the lines are', async () => {
      const { follow, fail, missing, end } = watched(ALL, 60 * MINUTE);
      follow();
      await pass(10 * MINUTE);
      fail(true);
      await pass(120 * MINUTE);
      fail(false);
      await pass(10 * MINUTE);
      end();
      expect(missing).toHaveLength(1);
      const { at, from, to } = missing[0]!;
      expect(to).toBe(at + 60 * MINUTE);
      expect(Math.abs(from - 70 * MINUTE)).toBeLessThanOrEqual(10 * SECOND);
    });

    it('not after an outage that ended before the lines it asked for', async () => {
      const { follow, fail, missing, end } = watched({ ...ALL, windowMs: 2 * MINUTE });
      await pass(10 * MINUTE);
      fail(true);
      await pass(5 * MINUTE);
      fail(false);
      await pass(4 * MINUTE);
      follow();
      await pass(20 * MINUTE);
      end();
      expect(missing).toEqual([]);
    });

    it('not to a page that has left as it took the lines', async () => {
      const { loki, write, fail, end } = watched();
      const onMissing = vi.fn();
      const onLines = vi.fn(() => stop());
      const stop = loki.tail(ALL, { onLines, onError() {}, onMissing });
      await pass(10 * MINUTE);
      fail(true);
      await pass(120 * MINUTE);
      write('while it was down');
      fail(false);
      await pass(10 * MINUTE);
      end();
      expect(onLines).toHaveBeenCalledTimes(1);
      expect(onMissing).not.toHaveBeenCalled();
    });

    it('from the start of the lines it asked for, when Loki was down before BBUI read it', async () => {
      const { follow, fail, missing, end } = watched();
      fail(true);
      await pass(5 * MINUTE);
      fail(false);
      await pass(MINUTE);
      follow();
      await pass(20 * MINUTE);
      end();
      expect(missing).toHaveLength(1);
      expect(missing[0]!.from).toBe(6 * MINUTE - ALL.windowMs);
    });
  });

  it('is answered again by a Loki that fails above 1 h, after a night hidden', async () => {
    const { write, answer } = store();
    const { follow, hide, asked, texts, errors } = followed((question) =>
      parseInt(question.query.since!) > 3600 ? down() : answer(question)
    );
    follow();
    await pass(5 * SECOND);
    hide(true);
    await pass(8 * 60 * MINUTE);
    hide(false);
    await pass(3 * MINUTE);
    write('after');
    await pass(MINUTE);
    expect(texts()).toEqual(['after']);
    await pass(60 * MINUTE);
    expect(texts()).toEqual(['after']);
    expect(errors.at(-1)).toBe(null);
    expect(asked.at(-1)!.query.since).toBe('15s');
  });

  it('takes a question that a hidden tab drops for no failure', async () => {
    const { answer } = store();
    let loki: (asked: Asked) => unknown = answer;
    const { follow, hide, asked } = followed((q) => loki(q));
    follow();
    await pass(60 * MINUTE);
    loki = hang;
    await pass(5 * SECOND);
    hide(true);
    loki = answer;
    hide(false);
    await pass(10 * SECOND);
    expect(asked.slice(-3).map(({ query }) => query.since)).toEqual(['15s', '15s', '15s']);
  });

  it('gives once the lines that two questions missed on their long way to Loki', async () => {
    const { write, answer } = store();
    let tripMs = 0;
    // Loki reads `since` when the question comes.
    const { follow, texts } = followed(async (asked) => {
      await new Promise((resolve) => setTimeout(resolve, tripMs));
      return answer(asked);
    });
    follow();
    await pass(6 * SECOND);
    write('missed', Date.now());
    tripMs = 25 * SECOND;
    await pass(40 * SECOND);
    tripMs = 0;
    await pass(MINUTE);
    expect(texts()).toEqual(['missed']);
  });

  it('reaches back to the call after a wait for its turn', async () => {
    const { write, answer } = store();
    const { follow, gate, texts } = followed(answer);
    follow();
    write('first');
    const other = gate(
      NEVER,
      () => new Promise<void>((resolve) => setTimeout(resolve, 40 * SECOND))
    );
    await pass(40 * SECOND);
    await other;
    expect(texts()).toEqual(['first']);
  });

  it('gives a line once, one that comes 8 s late, and an equal text at another time', async () => {
    const { write, answer } = store();
    const { follow, deliveries } = followed(answer);
    follow();
    await pass(4 * SECOND);
    write('same');
    await pass(SECOND);
    await pass(4 * SECOND);
    write('same');
    write('late', Date.now() - 8 * SECOND);
    await pass(MINUTE);
    expect(deliveries).toEqual([
      { texts: ['same'], more: false },
      { texts: ['late', 'same'], more: false },
    ]);
  });

  it.each([
    [LOG_QUERY_LIMIT - 1, false],
    [LOG_QUERY_LIMIT, true],
  ])('of %i lines in one answer says whether there are more: %s', async (n, more) => {
    const { write, answer } = store();
    const { follow, deliveries } = followed(answer);
    follow();
    for (let i = 0; i < n; i++) write(`line ${i}`, START + i);
    await pass(5 * SECOND);
    expect(deliveries).toHaveLength(1);
    expect(deliveries[0]!.texts).toHaveLength(n);
    expect(deliveries[0]!.more).toBe(more);
  });

  it('says a silence at the second one in a row, goes on asking, and says when it is over', async () => {
    const { write, answer } = store();
    let loki: (asked: Asked) => unknown = down;
    const { follow, asked, errors, texts } = followed((q) => loki(q));
    follow();
    await pass(5 * SECOND);
    expect(errors).toEqual([]);
    await pass(5 * SECOND);
    expect(errors).toEqual([DOWN]);
    write('while it was down');
    await pass(5 * MINUTE);
    expect(asked).toHaveLength(12);
    expect(errors).toEqual([DOWN]);
    loki = answer;
    await pass(30 * SECOND);
    expect(errors).toEqual([DOWN, null]);
    await pass(MINUTE);
    expect(errors).toEqual([DOWN, null]);
    expect(texts()).toEqual(['while it was down']);
  });

  it('says nothing of one silence between two answers', async () => {
    const { answer } = store();
    let loki: (asked: Asked) => unknown = down;
    const { follow, errors, asked } = followed((q) => loki(q));
    follow();
    await pass(5 * SECOND);
    loki = answer;
    await pass(5 * SECOND);
    expect(asked).toHaveLength(2);
    expect(errors).toEqual([]);
  });

  it('says at once why Loki refuses the question', async () => {
    const { follow, errors } = followed(() =>
      Promise.reject<unknown>(new ReadError('rejected', 'parse error'))
    );
    follow();
    await pass(5 * SECOND);
    expect(errors).toEqual(['parse error']);
  });

  it('asks nothing in a hidden tab, and once at once when it shows, from its last question', async () => {
    const { write, answer } = store();
    const { follow, hide, asked, deliveries } = followed(answer);
    follow();
    write('a');
    await pass(5 * SECOND);
    hide(true);
    asked.length = 0;
    for (let i = 0; i < 4; i++) {
      await pass(30 * MINUTE);
      write(`b${i}`);
    }
    expect(asked).toEqual([]);
    hide(false);
    await pass(0);
    expect(asked.map(({ query }) => query.since)).toEqual(['7210s']);
    expect(deliveries).toEqual([
      { texts: ['a'], more: false },
      { texts: ['b0', 'b1', 'b2', 'b3'], more: false },
    ]);
  });

  it('gives the newest lines after a time hidden with more than Loki gives', async () => {
    const { write, answer } = store();
    const { follow, hide, deliveries } = followed(answer);
    follow();
    hide(true);
    await pass(2 * 60 * MINUTE);
    for (let i = 0; i <= LOG_QUERY_LIMIT; i++) write(`line ${i}`, START + MINUTE + i);
    hide(false);
    await pass(0);
    expect(deliveries).toHaveLength(1);
    expect(deliveries[0]!.more).toBe(true);
    expect(deliveries[0]!.texts[0]).toBe('line 1');
    expect(deliveries[0]!.texts.at(-1)).toBe(`line ${LOG_QUERY_LIMIT}`);
  });

  it('asks for 30 days at most after a longer time hidden, and says that there are more', async () => {
    const { write, answer } = store();
    const { follow, hide, asked, deliveries } = followed(answer);
    follow();
    write('a');
    await pass(5 * SECOND);
    hide(true);
    await pass(31 * 24 * 60 * MINUTE);
    write('b');
    hide(false);
    await pass(5 * SECOND);
    expect(asked.map(({ query }) => query.since)).toEqual(['15s', '2592000s', '15s']);
    expect(deliveries).toEqual([
      { texts: ['a'], more: false },
      { texts: ['b'], more: true },
    ]);
  });

  it('leaves nothing out of a full answer that goes on from the one before', async () => {
    const { write, answer } = store();
    const { follow, deliveries } = followed(answer);
    follow();
    await pass(4 * SECOND);
    for (let i = 0; i < LOG_QUERY_LIMIT; i++) write(`first ${i}`, START + 3 * SECOND + i);
    await pass(5 * SECOND);
    for (let i = 0; i < 10; i++) write(`then ${i}`, START + 8 * SECOND + i);
    await pass(SECOND);
    expect(deliveries.map(({ texts, more }) => [texts.length, more])).toEqual([
      [LOG_QUERY_LIMIT, true],
      [10, false],
    ]);
  });

  it('drops the question in flight when the tab hides, and loses no line of it', async () => {
    const { write, answer } = store();
    let loki: (asked: Asked) => unknown = hang;
    const { follow, hide, errors, texts, gate } = followed((q) => loki(q));
    follow();
    write('a');
    await pass(5 * SECOND);
    hide(true);
    // Its place is free.
    expect(await gate(NEVER, () => Promise.resolve('free'))).toBe('free');
    loki = answer;
    await pass(2 * 60 * MINUTE);
    hide(false);
    await pass(0);
    expect(texts()).toEqual(['a']);
    expect(errors).toEqual([]);
  });

  it('does not put together a failure from before a long time hidden and one after', async () => {
    const { follow, hide, asked, errors } = followed(down);
    follow();
    await pass(5 * SECOND);
    expect(asked).toHaveLength(1);
    hide(true);
    await pass(10 * MINUTE);
    hide(false);
    await pass(0);
    expect(asked).toHaveLength(2);
    expect(errors).toEqual([]);
    await pass(5 * SECOND);
    expect(errors).toEqual([DOWN]);
  });

  it('that begins in a hidden tab asks when it shows', async () => {
    const { follow, hide, asked } = followed(store().answer);
    hide(true);
    follow();
    await pass(MINUTE);
    expect(asked).toEqual([]);
    hide(false);
    await pass(0);
    expect(asked.map(({ query }) => query.since)).toEqual(['70s']);
  });

  it('ends with its reader, the question in flight too', async () => {
    let come = () => {};
    const { follow, hide, asked, deliveries, errors, gate } = followed(
      () => new Promise((resolve) => (come = () => resolve(streams('c001', ['1000000', 'a']))))
    );
    const stop = follow();
    await pass(5 * SECOND);
    expect(asked).toHaveLength(1);
    stop();
    come();
    expect(await gate(NEVER, () => Promise.resolve('free'))).toBe('free');
    hide(true);
    hide(false);
    await pass(5 * MINUTE);
    expect(asked).toHaveLength(1);
    expect(deliveries).toEqual([]);
    expect(errors).toEqual([]);
  });

  it('leaves no listener on the role behind, which lasts as long as the login', async () => {
    const { follow, role } = followed(store().answer);
    const added = vi.spyOn(role(), 'addEventListener');
    const removed = vi.spyOn(role(), 'removeEventListener');
    const stop = follow();
    await pass(MINUTE);
    stop();
    expect(added).toHaveBeenCalled();
    expect(removed.mock.calls).toEqual(added.mock.calls);
  });

  it('asks nothing when its reader leaves before the first question', async () => {
    const { follow, asked } = followed(store().answer);
    follow()();
    await pass(MINUTE);
    expect(asked).toEqual([]);
  });

  it('calls nobody any more once its reader has left within a call', async () => {
    const { write, answer } = store();
    let loki: (asked: Asked) => unknown = down;
    const { loki: reader } = setup((q) => loki(q));
    const heard: unknown[] = [];
    const stop = reader.tail(ALL, {
      onLines: (lines) => heard.push(lines),
      onError(message) {
        heard.push(message);
        if (message === null) stop();
      },
    });
    write('a');
    await pass(10 * SECOND);
    loki = answer;
    await pass(5 * MINUTE);
    expect(heard).toEqual([DOWN, null]);
  });

  describe('on a list of hosts cut in two', () => {
    const LONG = { ...ALL, group: 'fn_compute' };
    const hosts = names(400);
    const [one, two] = [hosts[0]!, hosts.at(-1)!];
    const isFirst = ({ query }: Asked) => query.query!.includes(one);

    it('follows both parts, one after the other', async () => {
      const { write, answer } = store();
      const { follow, asked, deliveries } = followed(answer, LONG, hosts);
      follow();
      write('b', START + 2, two);
      write('a', START + 1, one);
      write('other', START + 1, 'login1');
      await pass(5 * SECOND);
      expect(asked.map(isFirst)).toEqual([true, false]);
      expect(deliveries).toEqual([{ texts: ['a', 'b'], more: false }]);
    });

    it('says that there are more when one part is full', async () => {
      const { write, answer } = store();
      const { follow, deliveries } = followed(answer, LONG, hosts);
      follow();
      for (let i = 0; i < LOG_QUERY_LIMIT; i++) write(`line ${i}`, START + i, two);
      write('a', START, one);
      await pass(5 * SECOND);
      expect(deliveries.map(({ texts, more }) => [texts.length, more])).toEqual([[1001, true]]);
    });

    it('loses no line of the first part while the second one takes its time', async () => {
      const { write, answer } = store();
      let slow = true;
      const { follow, deliveries } = followed(
        async (asked) => {
          if (slow && !isFirst(asked)) {
            slow = false;
            await new Promise((resolve) => setTimeout(resolve, READ_TIMEOUT_MS - SECOND));
          }
          return answer(asked);
        },
        LONG,
        hosts
      );
      follow();
      // The first part has answered, the second one has not.
      await pass(6 * SECOND);
      write('a', Date.now(), one);
      await pass(32 * SECOND);
      write('b', Date.now(), two);
      await pass(MINUTE);
      expect(deliveries.map((d) => d.texts)).toEqual([['b'], ['a']]);
    });
  });

  it.each([
    ['a list of hosts that is too long', { ...ALL, group: 'fn_compute' }, names(5000)],
    ['filters that exclude each other', { ...ALL, group: 'fn_compute', host: 'g0' }, ['c001']],
  ])('asks nothing for %s, and leaves it to the page to say', async (_, q, hosts) => {
    const { follow, asked, deliveries, errors } = followed(store().answer, q, hosts);
    follow();
    await pass(MINUTE);
    expect([asked, deliveries, errors]).toEqual([[], [], []]);
  });

  describe('for a login that is not an operator', () => {
    it('asks nothing and calls nobody, whatever the login becomes', async () => {
      const { write, answer } = store();
      const { follow, lose, regain, hide, asked, deliveries, errors } = followed(answer);
      write('a');
      lose();
      const stop = follow();
      await pass(MINUTE);
      regain();
      hide(true);
      hide(false);
      await pass(MINUTE);
      expect([asked, deliveries, errors]).toEqual([[], [], []]);
      stop();
    });

    it.each([undefined, new LoginRefused('Your login is no longer accepted.')])(
      'stops for good the question in flight and the next ones, for the reason %s',
      async (reason) => {
        const { follow, lose, regain, hide, asked, deliveries, errors, gate } = followed(hang);
        follow();
        await pass(5 * SECOND);
        lose(reason);
        expect(await gate(NEVER, () => Promise.resolve('free'))).toBe('free');
        regain();
        hide(true);
        hide(false);
        await pass(5 * MINUTE);
        expect(asked).toHaveLength(1);
        expect([deliveries, errors]).toEqual([[], []]);
      }
    );
  });
});

describe('audit', () => {
  const HOUR = 60 * MINUTE;
  const DAY = 24 * HOUR;
  const FIRST = '86400s';

  /** Reads the packs' actions on a Loki that holds lines; `sinces` is how far back each went. */
  function audited() {
    const loki = store();
    let answer: (asked: Asked) => unknown = loki.answer;
    const site = setup((q) => answer(q));
    const read = async ({ loki } = site) => {
      const { lines, more } = await loki.audit(NEVER);
      const texts = lines.data.result.flatMap(({ values }) => values.map(([, text]) => text));
      return { texts: texts.sort(), more };
    };
    const writeMany = (n: number, from: number, prefix: string) => {
      for (let i = 0; i < n; i++) loki.write(`${prefix}${i}`, from + i);
    };
    return {
      ...site,
      write: loki.write,
      writeMany,
      read,
      /** What a page that opens now reads. */
      opened: () => read(setup((q) => answer(q))),
      sinces: () => site.asked.map(({ query }) => query.since),
      fail: (failing: boolean) => (answer = failing ? down : loki.answer),
    };
  }

  it('asks for the lines of a day, then from 1 h 15 before the last answered one', async () => {
    const { read, write, asked } = audited();
    write('old', START - DAY - MINUTE);
    write('a', START - HOUR);
    expect(await read()).toEqual({ texts: ['a'], more: false });
    await pass(30 * SECOND);
    write('b');
    expect(await read()).toEqual({ texts: ['a', 'b'], more: false });
    const query = '{job="syslog", app=~"bluebanquise-.*-api"} |= "AUDIT"';
    expect(asked).toEqual([
      { path: LINES, query: { query, since: FIRST, limit: '1000' } },
      { path: LINES, query: { query, since: '4530s', limit: '1000' } },
    ]);
  });

  it('gives a line that comes back once', async () => {
    const { read, write } = audited();
    write('a', START - 5 * SECOND);
    await read();
    await pass(SECOND);
    expect((await read()).texts).toEqual(['a']);
  });

  it('asks for the day again while it has no line', async () => {
    const { read, write, sinces } = audited();
    expect(await read()).toEqual({ texts: [], more: false });
    // It reached Loki a minute late.
    write('late', START - MINUTE);
    await pass(30 * SECOND);
    expect((await read()).texts).toEqual(['late']);
    expect(sinces()).toEqual([FIRST, FIRST]);
  });

  it('drops the lines older than a day, and asks for the day again once none is left', async () => {
    const { read, write, sinces } = audited();
    write('a', START - 23 * HOUR);
    write('b', START - 22 * HOUR);
    await read();
    await pass(90 * MINUTE);
    expect((await read()).texts).toEqual(['b']);
    await pass(HOUR);
    expect((await read()).texts).toEqual([]);
    expect(sinces()).toEqual([FIRST, '9900s', FIRST]);
  });

  it('asks for a day at most', async () => {
    const { read, write, sinces } = audited();
    write('a');
    await read();
    await pass(DAY - MINUTE);
    write('b');
    expect((await read()).texts).toEqual(['a', 'b']);
    expect(sinces()).toEqual([FIRST, FIRST]);
  });

  it('reaches back over a question that failed', async () => {
    const { read, write, fail, sinces } = audited();
    write('a');
    await read();
    fail(true);
    await pass(30 * SECOND);
    await expect(read()).rejects.toThrow(DOWN);
    fail(false);
    await pass(30 * SECOND);
    expect((await read()).texts).toEqual(['a']);
    expect(sinces()).toEqual([FIRST, '4530s', '4560s']);
  });

  it.each([MINUTE, 5 * MINUTE])(
    'gives once an action of an outage that reaches Loki %i ms after it',
    async (lateMs) => {
      const { read, write, fail, sinces } = audited();
      write('before', START - HOUR);
      await read();
      fail(true);
      for (let i = 0; i < 4; i++) {
        await pass(30 * SECOND);
        await expect(read()).rejects.toThrow(DOWN);
      }
      fail(false);
      const written = START + 20 * SECOND;
      const every30s = async (ms: number) => {
        let texts: string[] = [];
        for (let passed = 0; passed < ms; passed += 30 * SECOND) {
          await pass(30 * SECOND);
          ({ texts } = await read());
        }
        return texts;
      };
      expect(await every30s(lateMs)).toEqual(['before']);
      write('drain', written);
      expect(await every30s(30 * SECOND)).toEqual(['before', 'drain']);
      expect(await every30s(HOUR - 10 * MINUTE)).toEqual(['before', 'drain']);
      expect(sinces().at(-1)).toBe('4530s');
    }
  );

  it('gives once an action of an outage of 25 min, resent 5 min after it', async () => {
    const { read, write, fail } = audited();
    write('before', START - HOUR);
    await read();
    fail(true);
    for (let i = 0; i < 50; i++) {
      await pass(30 * SECOND);
      await expect(read()).rejects.toThrow(DOWN);
    }
    fail(false);
    for (let i = 0; i < 10; i++) {
      await pass(30 * SECOND);
      expect((await read()).texts).toEqual(['before']);
    }
    write('drain', START + SECOND);
    for (let i = 0; i < 2; i++) {
      await pass(30 * SECOND);
      expect((await read()).texts).toEqual(['before', 'drain']);
    }
  });

  it('gives an action that comes late after an outage between two questions', async () => {
    const { read, write } = audited();
    write('before', START - HOUR);
    await read();
    await pass(30 * SECOND);
    await read();
    write('restart', START + 5 * SECOND);
    await pass(30 * SECOND);
    expect((await read()).texts).toEqual(['before', 'restart']);
  });

  it('leaves no hole behind a full answer, and says so until it has a whole day', async () => {
    const { read, write, writeMany } = audited();
    write('before', START - MINUTE);
    expect((await read()).more).toBe(false);
    // A tab hidden for five hours, with more lines than an answer holds.
    writeMany(LOG_QUERY_LIMIT + 1, START + 2 * HOUR, 'x');
    await pass(5 * HOUR);
    const { texts, more } = await read();
    expect(texts).toHaveLength(LOG_QUERY_LIMIT);
    expect(texts).not.toContain('before');
    expect(texts).not.toContain('x0');
    expect(more).toBe(true);
    await pass(30 * SECOND);
    write('after');
    const next = await read();
    expect(next.texts).toHaveLength(LOG_QUERY_LIMIT);
    expect(next.texts).toContain('after');
    expect(next.more).toBe(true);
    // The oldest line kept was written 2 h after the start.
    await pass(21 * HOUR - MINUTE);
    write('later');
    expect((await read()).more).toBe(true);
    await pass(MINUTE);
    expect(await read()).toEqual({ texts: ['after', 'later'], more: false });
  });

  it('joins a full answer to the lines it reaches, and keeps the newest 1000', async () => {
    const { read, write, writeMany } = audited();
    write('old', START - HOUR);
    write('a', START - SECOND);
    await read();
    writeMany(LOG_QUERY_LIMIT - 1, START + SECOND, 'x');
    await pass(30 * SECOND);
    const { texts, more } = await read();
    expect(texts).toHaveLength(LOG_QUERY_LIMIT);
    expect(texts).toContain('a');
    expect(texts).not.toContain('old');
    expect(more).toBe(true);
  });

  it('says that it left some out when an answer that is not full makes them too many', async () => {
    const { read, writeMany } = audited();
    // Older than the next question reaches.
    writeMany(990, START - 2 * HOUR, 'old');
    expect((await read()).more).toBe(false);
    writeMany(20, START + SECOND, 'new');
    await pass(30 * SECOND);
    const { texts, more } = await read();
    expect(texts).toHaveLength(LOG_QUERY_LIMIT);
    expect(texts).toEqual(expect.arrayContaining(['old10', 'new0', 'new19']));
    expect(texts).not.toContain('old9');
    expect(more).toBe(true);
  });

  it('keeps what a page that opens now would read, however the lines came', async () => {
    const { read, opened, write, writeMany } = audited();
    writeMany(600, START - HOUR, 'a');
    expect((await read()).more).toBe(false);
    writeMany(600, START + SECOND, 'b');
    await pass(30 * SECOND);
    const kept = await read();
    expect(kept.texts).toHaveLength(LOG_QUERY_LIMIT);
    expect(kept.more).toBe(true);
    expect(kept).toEqual(await opened());
    for (const text of ['c', 'd', 'e']) {
      write(text);
      // Older than every line kept.
      write(`late ${text}`, START - 2 * HOUR);
      write(`late too ${text}`, START - MINUTE - HOUR);
      await pass(30 * SECOND);
      expect(await read()).toEqual(await opened());
    }
    // The oldest line kept was written an hour before the start.
    await pass(23 * HOUR - 3 * MINUTE);
    expect((await read()).more).toBe(true);
    await pass(3 * MINUTE);
    expect((await read()).more).toBe(false);
  });

  it('gives no line cut from the same millisecond as one it keeps', async () => {
    const { read, opened, write } = audited();
    const writeEvery2nd = (from: number) => {
      for (let i = from; i < 1200; i += 2) write(`x${i}`, START - SECOND + i / 1000);
    };
    writeEvery2nd(0);
    expect((await read()).more).toBe(false);
    writeEvery2nd(1);
    for (let i = 0; i < 3; i++) {
      await pass(30 * SECOND);
      const kept = await read();
      expect(kept.texts).toHaveLength(LOG_QUERY_LIMIT);
      expect(kept.more).toBe(true);
      expect(kept).toEqual(await opened());
      write(`after ${i}`);
    }
  });

  it('says that a full answer may leave out an older line that came late', async () => {
    const { read, write, writeMany } = audited();
    write('a', START - SECOND);
    await read();
    write('late', START - 2 * SECOND);
    writeMany(LOG_QUERY_LIMIT - 1, START + SECOND, 'x');
    await pass(30 * SECOND);
    const { texts, more } = await read();
    expect(texts).toContain('a');
    expect(texts).not.toContain('late');
    expect(more).toBe(true);
  });

  it('says that a full first answer left some out', async () => {
    const { read, writeMany } = audited();
    writeMany(LOG_QUERY_LIMIT + 1, START - HOUR, 'x');
    const { texts, more } = await read();
    expect(texts).toHaveLength(LOG_QUERY_LIMIT);
    expect(more).toBe(true);
  });

  it('asks for the day again when the clock was set back', async () => {
    const { read, write, sinces } = audited();
    write('a', START - HOUR);
    await pass(MINUTE);
    write('b', START - MINUTE);
    await read();
    vi.setSystemTime(START);
    expect(await read()).toEqual({ texts: ['a', 'b'], more: false });
    expect(sinces()).toEqual([FIRST, FIRST]);
  });

  it('leaves before the questions of the pages that wait', async () => {
    const { loki, asked } = setup(() => streams('c001'));
    const all = [loki.query(ALL, NEVER), loki.query(ALL, NEVER), loki.audit(NEVER)];
    await Promise.all(all);
    expect(asked.map(({ query }) => query.query!.includes('AUDIT'))).toEqual([false, true, false]);
  });

  it('is refused to a viewer, and starts anew for the next operator', async () => {
    const { read, write, lose, regain, asked, sinces } = audited();
    write('a');
    await read();
    lose();
    await expect(read()).rejects.toThrow('Your account cannot read Loki.');
    expect(asked).toHaveLength(1);
    regain();
    await pass(SECOND);
    expect((await read()).texts).toEqual(['a']);
    expect(sinces()).toEqual([FIRST, FIRST]);
  });

  it("keeps no line once the login is a viewer's, though nobody reads again", async () => {
    setFlagsFromString('--expose-gc');
    const collect = runInNewContext('gc') as () => void;
    const { loki, write, lose } = audited();
    write('a');
    const kept = new WeakRef((await loki.audit(NEVER)).lines.data.result[0]!);
    const isKept = async () => {
      // A WeakRef holds its object until the task ends.
      await pass(0);
      collect();
      return kept.deref() !== undefined;
    };
    expect(await isKept()).toBe(true);
    lose();
    expect(await isKept()).toBe(false);
  });
});
