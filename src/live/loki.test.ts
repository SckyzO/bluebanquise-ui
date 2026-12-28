import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LoginRefused } from '../app/session';
import { DEFAULT_CONFIG } from '../config';
import { LOG_QUERY_LIMIT, type LogQuery } from '../data/logQuery';
import { ReadError } from '../data/readError';
import type { LokiQueryResponse } from '../data/wire';
import { browserClock } from './clock';
import { createGate } from './gate';
import type { HttpReader } from './http';
import { createLoki } from './loki';

const LINES = '/bbui/relay/loki/loki/api/v1/query_range';
const UNITS = '/bbui/relay/loki/loki/api/v1/label/app/values';
const MINUTE = 60_000;
const NEVER = new AbortController().signal;
const ALL: LogQuery = {
  host: '',
  group: '',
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

/** Loki as `answer` plays it, for an operator; `asked` is each question that left. */
function setup(answer: (asked: Asked) => unknown, hosts: readonly string[] = []) {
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
  const loki = createLoki({
    http,
    gate,
    clock: browserClock,
    basePath: '/bbui/',
    logs: DEFAULT_CONFIG.logs,
    hostsOf: () => hosts,
    operator: () => operator.signal,
  });
  return {
    loki,
    gate,
    asked,
    /** The login is a viewer's from now on, or is refused. */
    lose: (reason?: Error) => operator.abort(reason),
    regain: () => (operator = new AbortController()),
  };
}
const hang = () => new Promise<never>(() => {});

beforeEach(() => {
  vi.useFakeTimers({ now: Date.parse('2026-12-28T10:00:00Z') });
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
