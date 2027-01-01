import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LoginRefused } from '../app/session';
import { LIVE_DEFAULTS } from '../config';
import { parseMatchers } from '../data/matchers';
import { fromRules } from '../data/normalize';
import {
  alertsDayQuery,
  coverageQuery,
  gpuNowQuery,
  gpuQuery,
  hostQuery,
  nameLots,
  trialFailedQuery,
  trialPastQuery,
  servicesDayQuery,
} from '../data/promql';
import { TrialRefused } from '../data/trial';
import { lineOf } from '../data/thresholds';
import type { GpuNowQuery } from '../data/wire';
import { rulesAnswer } from '../sim/rules';
import error422 from './fixtures/error-422.json';
import gpuNow from './fixtures/gpu-now.json';
import gpuRange from './fixtures/gpu-range.json';
import rangeAnswer from './fixtures/range.json';
import {
  ALERTS,
  down,
  hang,
  json,
  liveSite,
  PENDING,
  QUERY,
  RANGE,
  refuse,
  RULES,
  type Answer,
} from './fixtures/site';
import { READ_TIMEOUT_MS } from './http';

const config = {
  ...LIVE_DEFAULTS,
  hosts: { ...LIVE_DEFAULTS.hosts, labels: ['node'], bmcName: 'bmc-{host}' },
  alerts: { ...LIVE_DEFAULTS.alerts, ignore: parseMatchers('alertname="Watchdog"') },
  kpis: {
    cpuAllocated: 'site_cpu',
    gpuAllocated: 'site_gpu',
    clusterPower: 'site_power',
    jobsRunning: 'site_running',
    jobsPending: 'site_pending',
    storageUsed: 'site_used',
    storageFree: 'site_free',
  },
};
const rules = config.hosts;
const window = { start: 1_798_005_872_500, end: 1_798_005_931_000, stepMs: 15_000 };
const NONE = { status: 'success', data: { resultType: 'matrix', result: [] } };
const TEN: GpuNowQuery[] = [
  'temperature',
  'memoryTemperature',
  'utilization',
  'memoryUsed',
  'memoryCapacity',
  'power',
  'smClock',
  'xid',
  'pcieReplays',
  'energy',
];

beforeEach(() => {
  vi.useFakeTimers({ now: window.end });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** A site whose inventory has answered; `queries` is each question asked since. */
async function setup(first: Record<string, Answer> = {}) {
  const site = liveSite(config);
  Object.assign(site.answers, first);
  site.source.subscribe(() => {});
  await vi.advanceTimersByTimeAsync(1_000);
  const queries: Record<string, string>[] = [];
  const answering = (url: string, answer: Answer) => {
    site.answers[url] = (query, signal) => {
      queries.push(Object.fromEntries(query));
      return answer(query, signal);
    };
  };
  return { ...site, queries, answering };
}

describe('the storage', () => {
  const END = 1_798_005_931_400;
  const LAST = 1_798_005_931;
  const mounted = (mountpoint: string, more: object) => ({
    metric: { mountpoint, ...more },
  });

  it('asks the expression as it is written, a point an hour for 7 days, the last one now', async () => {
    const { source, answering, queries } = await setup();
    const login = (instance: string, now: string) => ({
      ...mounted('/scratch', { instance }),
      values: [
        [LAST - 3600, '0.5'],
        [LAST, now],
      ],
    });
    const result = [login('login1', '0.90'), login('login2', '0.91')];
    answering(RANGE, () => json({ status: 'success', data: { resultType: 'matrix', result } }));
    const use = await source.queryStorageUsed({ end: END });
    expect(queries).toEqual([
      { query: 'site_used', start: `${LAST - 7 * 86_400}`, end: `${LAST}`, step: '3600' },
    ]);
    expect(use).toEqual({
      end: LAST * 1000,
      fileSystems: [
        {
          mountpoint: '/scratch',
          points: [
            { t: (LAST - 3600) * 1000, v: 0.5 },
            { t: LAST * 1000, v: 0.91 },
          ],
        },
      ],
    });
  });

  it('asks the bytes left now', async () => {
    const { source, answering, queries } = await setup();
    const result = [
      { ...mounted('/scratch', { instance: 'login1' }), value: [LAST, '2e12'] },
      { ...mounted('/scratch', { instance: 'login2' }), value: [LAST, '1e12'] },
      { ...mounted('/home', {}), value: [LAST, 'NaN'] },
    ];
    answering(QUERY, () => json({ status: 'success', data: { resultType: 'vector', result } }));
    expect([...(await source.queryStorageFree({ end: END }))]).toEqual([['/scratch', 1e12]]);
    expect(queries).toEqual([{ query: 'site_free', time: '1798005931.4' }]);
  });

  it('fails with the words of Prometheus, and for an answer of another kind', async () => {
    const { source, answering } = await setup();
    answering(RANGE, () => json(error422, 422));
    await expect(source.queryStorageUsed({ end: END })).rejects.toThrow(error422.error);
    answering(QUERY, () => json(NONE));
    await expect(source.queryStorageFree({ end: END })).rejects.toThrow();
  });

  it('asks nothing on a site without the expressions', async () => {
    const site = liveSite(LIVE_DEFAULTS);
    await expect(site.source.queryStorageUsed({ end: END })).rejects.toThrow(/storageUsed is not/);
    await expect(site.source.queryStorageFree({ end: END })).rejects.toThrow(/storageFree is not/);
    expect(site.asked).not.toContain(RANGE);
  });
});

describe('queryRange', () => {
  it('asks the points of the steps after the start, up to the end, by the host rules', async () => {
    const { source, answering, queries } = await setup();
    answering(RANGE, () => json(rangeAnswer));
    const series = await source.queryRange({ metric: 'cpu', host: 'c017', ...window });
    expect(queries).toEqual([
      {
        query: hostQuery('cpu', 'c017', rules),
        start: '1798005885',
        end: '1798005930',
        step: '15',
      },
    ]);
    expect(series).toEqual({
      name: '',
      points: [
        { t: 1_798_005_900_000, v: 335455.2846314445 },
        { t: 1_798_005_915_000, v: 565562.1935607268 },
        { t: 1_798_005_930_000, v: 543684.7781999089 },
      ],
    });
  });

  it('leaves out a start that is on a step: the point before the window', async () => {
    const { source, answering, queries } = await setup();
    answering(RANGE, () => json(NONE));
    await source.queryRange({ metric: 'cpu', host: 'c017', start: 0, end: 30_000, stepMs: 5_000 });
    expect(queries[0]).toMatchObject({ start: '5', end: '30', step: '5' });
  });

  it.each([
    ['cpuAllocRatio', 'site_cpu'],
    ['gpuAllocRatio', 'site_gpu'],
    ['clusterPowerW', 'site_power'],
    ['jobsRunning', 'site_running'],
    ['jobsPending', 'site_pending'],
  ] as const)("asks the site's own expression for %s", async (metric, expression) => {
    const { source, answering, queries } = await setup();
    answering(RANGE, () => json(rangeAnswer));
    await source.queryRange({ metric, ...window });
    expect(queries.map((q) => q.query)).toEqual([expression]);
  });

  it('rejects a host the inventory does not have, and asks nothing', async () => {
    const { source, answering, queries } = await setup();
    answering(RANGE, () => json(NONE));
    answering(QUERY, () => json(gpuNow));
    const message = 'Not in the inventory: zz9';
    await expect(source.queryRange({ metric: 'cpu', host: 'zz9', ...window })).rejects.toThrow(
      message
    );
    await expect(
      source.queryGpuRange({ metric: 'gpuPowerW', host: 'zz9', ...window })
    ).rejects.toThrow(message);
    await expect(source.queryGpus({ host: 'zz9', start: 0, end: 60_000 })).rejects.toThrow(message);
    expect(queries).toEqual([]);
  });

  it('asks for any host while the inventory has not answered', async () => {
    const { source, answers } = liveSite(config);
    answers[RANGE] = () => json(NONE);
    await expect(
      source.queryRange({ metric: 'cpu', host: 'zz9', ...window })
    ).resolves.toMatchObject({ points: [] });
  });

  it('gives no point for a host with no series', async () => {
    const { source, answering } = await setup();
    answering(RANGE, () => json(NONE));
    expect(await source.queryRange({ metric: 'powerW', host: 'c017', ...window })).toEqual({
      name: '',
      points: [],
    });
  });

  it("rejects with the tool's own message", async () => {
    const { source, answering } = await setup();
    answering(RANGE, () => json(error422, 422));
    await expect(source.queryRange({ metric: 'clusterPowerW', ...window })).rejects.toThrow(
      error422.error
    );
  });

  it.each([
    [{ status: 'success', data: { resultType: 'vector', result: [] } }],
    [{ status: 'success', data: { resultType: 'matrix', result: [{ metric: {} }] } }],
    [{ status: 'error', data: { resultType: 'matrix', result: [] } }],
  ])('says that it cannot read %j', async (body) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { source, answering } = await setup();
    answering(RANGE, () => json(body));
    await expect(source.queryRange({ metric: 'clusterPowerW', ...window })).rejects.toThrow(
      'Prometheus answered something BBUI cannot read.'
    );
  });
});

it('queryGpuRange gives a series for each GPU of the host', async () => {
  const { source, answering, queries } = await setup();
  answering(RANGE, () => json(gpuRange));
  const series = await source.queryGpuRange({ metric: 'gpuTemperature', host: 'g042', ...window });
  expect(queries).toEqual([
    {
      query: gpuQuery('gpuTemperature', 'g042', rules),
      start: '1798005885',
      end: '1798005930',
      step: '15',
    },
  ]);
  expect(series.map((s) => [s.gpu, s.series.points.length])).toEqual([
    [0, 2],
    [1, 2],
    [2, 2],
    [3, 2],
  ]);
});

describe('queryGpus', () => {
  const question = { host: 'g042', start: window.end - 1_800_000, end: window.end };
  const textOf = (q: GpuNowQuery) => gpuNowQuery(q, 'g042', rules, 1_800_000);

  it('asks its ten numbers together, at the end of the window', async () => {
    const { source, answering, queries } = await setup();
    answering(QUERY, () => json(gpuNow));
    const gpus = await source.queryGpus(question);
    expect(queries).toEqual(TEN.map((q) => ({ query: textOf(q), time: '1798005931' })));
    expect(gpus.map((g) => g.index)).toEqual([0, 1, 2, 3]);
    expect(gpus[2]).toMatchObject({
      model: 'NVIDIA H100 80GB HBM3',
      busId: '00000000:C1:00.0',
      temperature: 91.2170648323372,
    });
  });

  it('asks nothing for a host with no GPU in the list of the cluster', async () => {
    const { source, answering, queries } = await setup();
    answering(QUERY, () => json(gpuNow));
    expect(await source.queryGpus({ ...question, host: 'c017' })).toEqual([]);
    expect(queries).toEqual([]);
  });

  it.each([
    ['has not answered', hang],
    ['could not be read', down],
  ])('asks for any host while the list of the GPUs %s', async (_, list) => {
    const { source, answering, queries } = await setup({ [QUERY]: list });
    answering(QUERY, () => json(gpuNow));
    await source.queryGpus({ ...question, host: 'c017' });
    expect(queries).toHaveLength(10);
  });

  it('leaves empty the column of a query that fails', async () => {
    const { source, answering } = await setup();
    answering(QUERY, (query, signal) =>
      query.get('query') === textOf('energy') ? down(query, signal) : json(gpuNow)
    );
    const gpus = await source.queryGpus(question);
    expect(gpus).toHaveLength(4);
    for (const gpu of gpus) {
      expect(gpu.energyKWh).toBeNull();
      expect(gpu.temperature).not.toBeNull();
    }
  });

  it('rejects when the login is refused after some have answered', async () => {
    const { source, answering } = await setup();
    answering(QUERY, async (query, signal) => {
      if (query.get('query') !== textOf('energy')) return json(gpuNow);
      await new Promise((resolve) => setTimeout(resolve, 1_000));
      return refuse(query, signal);
    });
    const ended = expect(source.queryGpus(question)).rejects.toThrow(LoginRefused);
    await vi.advanceTimersByTimeAsync(1_000);
    await ended;
  });

  it('rejects when they all fail', async () => {
    const { source, answering } = await setup();
    answering(QUERY, () => json({ error: 'Prometheus does not answer' }, 502));
    await expect(source.queryGpus(question)).rejects.toThrow('Prometheus does not answer');
  });
});

const answered = (resultType: string, result: unknown) =>
  json({ status: 'success', data: { resultType, result } });
/** A vector of these values, by the label `node` of this site. */
const byNode = (values: Record<string, string>) =>
  answered(
    'vector',
    Object.entries(values).map(([node, value]) => ({ metric: { node }, value: [1, value] }))
  );

describe('queryTrial', () => {
  const question = { query: 'temp # as typed', hosts: ['c017', 'mg1'], end: window.end };

  it('asks the query as it was typed, at that time, and reads the hosts by the labels of the site', async () => {
    const { source, answering, queries } = await setup();
    answering(QUERY, () => byNode({ c017: '57', g001: '3' }));
    expect(await source.queryTrial(question)).toEqual({
      label: 'node',
      values: new Map([['c017', 57]]),
    });
    expect(queries).toEqual([{ query: 'temp # as typed', time: '1798005931' }]);
  });

  it.each([
    ['scalar', [1, '1'], 'No series names a host of the inventory.'],
    ['matrix', [], 'This query gives a range. Wrap it, for example in max_over_time(…).'],
    [
      'vector',
      [{ metric: { node: 'zz9' }, value: [1, '1'] }],
      'No series names a host of the inventory.',
    ],
  ])('says why a %s is refused', async (type, result, message) => {
    const { source, answering } = await setup();
    answering(QUERY, () => answered(type, result));
    const refusal = source.queryTrial(question);
    await expect(refusal).rejects.toThrow(TrialRefused);
    await expect(refusal).rejects.toThrow(message);
  });

  it('gives the message of Prometheus when it refuses the query', async () => {
    const { source, answering } = await setup();
    const error = 'invalid parameter "query": 1:5: parse error: unexpected end of input';
    answering(QUERY, () => json({ status: 'error', errorType: 'bad_data', error }, 400));
    await expect(source.queryTrial(question)).rejects.toMatchObject({
      kind: 'rejected',
      message: error,
    });
  });

  it('tells a query too heavy for Prometheus from a Prometheus that does not answer', async () => {
    const { source, answering } = await setup();
    const error = 'query timed out in expression evaluation';
    answering(QUERY, () => json({ status: 'error', errorType: 'timeout', error }, 503));
    await expect(source.queryTrial(question)).rejects.toMatchObject({
      kind: 'down',
      message: error,
      answered: true,
    });
    // The relay says it in its own words, with no type.
    answering(QUERY, () => json({ error: 'Prometheus does not answer' }, 502));
    await expect(source.queryTrial(question)).rejects.toMatchObject({
      kind: 'down',
      answered: false,
      late: false,
    });
    // It waits 30 s, the page 35: whoever gives up says how long it waited.
    answering(QUERY, () => json({ error: 'Prometheus took more than 30 seconds' }, 504));
    await expect(source.queryTrial(question)).rejects.toMatchObject({ kind: 'down', late: true });
  });

  it('says that histograms are no number, of a GPU too', async () => {
    const { source, answering } = await setup();
    const metric = { node: 'c017', gpu: '0' };
    answering(QUERY, () => answered('vector', [{ metric, histogram: [1, { count: '1' }] }]));
    await expect(source.queryTrial(question)).rejects.toThrow('This query gives histograms.');
  });

  it('does not read a body that is no answer', async () => {
    const { source, answering } = await setup();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    // No label, then no value.
    const series = [{}, { metric: { host: 'c017' } }];
    const vectors = series.map((one) => ({
      status: 'success',
      data: { resultType: 'vector', result: [one] },
    }));
    for (const body of [{}, ...vectors]) {
      answering(QUERY, () => json(body));
      await expect(source.queryTrial(question)).rejects.toMatchObject({ kind: 'unreadable' });
    }
  });
});

describe('queryTrialPast', () => {
  const question = {
    query: 'temp',
    side: 'above' as const,
    threshold: 95,
    hosts: ['c017', 'mg1'],
    label: 'node',
    end: window.end,
  };
  const matrix = (...values: [number, string][]) =>
    answered('matrix', values.length === 0 ? [] : [{ metric: {}, values }]);

  it('asks for the points of 7 days, every 30 minutes, and for the passes that fail', async () => {
    const { source, answering, queries } = await setup();
    answering(RANGE, () => matrix([1_798_002_000, '60'], [1_798_003_800, '97']));
    answering(QUERY, () => byNode({ c017: '2', g001: '9' }));
    expect(await source.queryTrialPast(question)).toEqual({
      points: [
        [1_798_002_000_000, 60],
        [1_798_003_800_000, 97],
      ],
      failed: new Map([['c017', 2]]),
    });
    expect(queries).toEqual(
      expect.arrayContaining([
        {
          query: trialPastQuery('temp', 'above', 'node', ['c017', 'mg1']),
          start: '1797402600',
          end: '1798005600',
          step: '1800',
        },
        { query: trialFailedQuery('temp', 'above', 95), time: '1798005931' },
      ])
    );
  });

  it.each([
    ['above', '9'],
    ['below', '1'],
  ] as const)(
    'asks for the hosts in lots, one at a time, and keeps the furthest %s',
    async (side, kept) => {
      const { source, answering, queries } = await setup();
      const hosts = Array.from({ length: 900 }, (_, i) =>
        // Nothing in common, so that they take several lots.
        ((i + 1) * 0.618034).toString(36).slice(2, 11)
      );
      const lots = nameLots(hosts, 'node');
      expect(lots).toHaveLength(4);
      const values = ['5', '9', '1', '5'];
      let out = 0;
      answering(RANGE, async () => {
        expect(++out).toBe(1);
        await Promise.resolve();
        out--;
        return matrix([1800, values.shift()!]);
      });
      answering(QUERY, () => byNode({}));
      const { points } = await source.queryTrialPast({ ...question, side, hosts });
      expect(points).toEqual([[1_800_000, Number(kept)]]);
      const asked = queries.filter((q) => 'step' in q).map((q) => q.query);
      expect(asked).toEqual(lots.map((lot) => trialPastQuery('temp', side, 'node', lot)));
    }
  );

  it.each([
    [RANGE, QUERY],
    [QUERY, RANGE],
  ])('fails as a whole when %s fails, and gives up the other half', async (failing, other) => {
    const { source, answering } = await setup();
    let given: AbortSignal | undefined;
    answering(failing, down);
    answering(other, (query, signal) => {
      given = signal;
      return hang(query, signal);
    });
    await expect(source.queryTrialPast(question)).rejects.toThrow('The tool does not answer');
    expect(given?.aborted).toBe(true);
  });

  it('ends with its reader', async () => {
    const { source, answering, queries } = await setup();
    answering(RANGE, hang);
    answering(QUERY, hang);
    const left = new AbortController();
    const ended = expect(
      source.queryTrialPast({ ...question, signal: left.signal })
    ).rejects.toMatchObject({ name: 'AbortError' });
    await vi.advanceTimersByTimeAsync(0);
    expect(queries).toHaveLength(2);
    left.abort();
    await ended;
  });
});

describe('queryCovered', () => {
  // Two lines on memory with one selector, and two on temperature with another.
  const lines = fromRules(rulesAnswer()).flatMap((rule) => lineOf(rule) ?? []);
  const [memory] = lines.filter((l) => l.metric === 'memory');
  const [temperature] = lines.filter((l) => l.metric === 'temperature');
  const question = { host: 'mg1', lines, rangeMs: 1_800_000, end: window.end };
  const textOf = (line = memory!) => coverageQuery(line, 'mg1', rules, 1_800_000);
  /** What `count()` gives: one value with no label, and nothing at all for no series. */
  const counted = (n: number) =>
    json({
      status: 'success',
      data: {
        resultType: 'vector',
        result: n === 0 ? [] : [{ metric: {}, value: [window.end / 1000, String(n)] }],
      },
    });

  it("asks once for each selector, at the end of the range, by the site's own labels", async () => {
    const { source, answering, queries } = await setup();
    answering(QUERY, () => counted(2));
    expect(lines).toHaveLength(4);
    expect(await source.queryCovered(question)).toEqual(
      new Set([memory!.selector, temperature!.selector])
    );
    expect(queries).toEqual(
      [memory, temperature].map((line) => ({ query: textOf(line), time: '1798005931' }))
    );
  });

  it('leaves out a selector with no sample of the host', async () => {
    const { source, answering } = await setup();
    answering(QUERY, (query) => counted(query.get('query') === textOf() ? 0 : 1));
    expect(await source.queryCovered(question)).toEqual(new Set([temperature!.selector]));
  });

  it('rejects when one of its questions fails', async () => {
    const { source, answering } = await setup();
    answering(QUERY, (query, signal) =>
      query.get('query') === textOf() ? counted(1) : down(query, signal)
    );
    await expect(source.queryCovered(question)).rejects.toThrow('The tool does not answer');
  });

  it('asks nothing with no line', async () => {
    const { source, answering, queries } = await setup();
    answering(QUERY, () => counted(1));
    expect(await source.queryCovered({ ...question, lines: [] })).toEqual(new Set());
    expect(queries).toEqual([]);
  });

  it('rejects a host the inventory does not have, and asks nothing', async () => {
    const { source, answering, queries } = await setup();
    answering(QUERY, () => counted(1));
    await expect(source.queryCovered({ ...question, host: 'zz9' })).rejects.toThrow(
      'Not in the inventory: zz9'
    );
    expect(queries).toEqual([]);
  });

  it('leaves with its page, in flight or waiting for its turn, and the next one goes at once', async () => {
    const { source, answering, queries } = await setup();
    answering(QUERY, hang);
    const page = new AbortController();
    // Two questions each: three are out, and the last one waits.
    const ended = ['mg1', 'c017'].map((host) =>
      expect(source.queryCovered({ ...question, host, signal: page.signal })).rejects.toThrow(
        expect.objectContaining({ name: 'AbortError' })
      )
    );
    await vi.advanceTimersByTimeAsync(0);
    expect(queries).toHaveLength(3);
    page.abort();
    await Promise.all(ended);
    await vi.advanceTimersByTimeAsync(0);
    expect(queries).toHaveLength(3);
    answering(QUERY, () => counted(1));
    expect(await source.queryCovered(question)).toHaveProperty('size', 2);
  });

  it('rejects once the login is refused', async () => {
    const { source, answering, queries, session } = await setup();
    answering(QUERY, () => counted(1));
    session.refuse();
    await expect(source.queryCovered(question)).rejects.toThrow(LoginRefused);
    expect(queries).toEqual([]);
  });
});

describe('the questions of a page, all at once', () => {
  const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);
  const METRICS = [
    'clusterPowerW',
    'cpuAllocRatio',
    'cpu',
    'memory',
    'temperature',
    'powerW',
  ] as const;

  /** Six charts asked of a Prometheus that `answer`s so; `ended` has the outcome of each. */
  async function sixCharts(answer: Answer) {
    const site = await setup();
    site.answering(RANGE, answer);
    const page = new AbortController();
    const ended: string[] = [];
    for (const metric of METRICS) {
      site.source.queryRange({ metric, host: 'c017', ...window, signal: page.signal }).then(
        () => ended.push('answered'),
        (error: Error) => ended.push(error.name === 'AbortError' ? 'left' : error.message)
      );
    }
    await pass(0);
    return { ...site, page, ended };
  }

  it('are three at the most, and Alertmanager is read on time', async () => {
    const { queries, asked } = await sixCharts(hang);
    expect(queries).toHaveLength(3);
    asked.length = 0;
    await pass(30_000);
    expect(queries).toHaveLength(3);
    expect(asked.filter((url) => url === ALERTS)).toHaveLength(3);
  });

  const LATE = 'BBUI took more than 35 seconds.';

  it('end together at the first time limit when Prometheus hangs', async () => {
    const { queries, ended } = await sixCharts(hang);
    await pass(READ_TIMEOUT_MS);
    expect(ended).toEqual(Array(6).fill(LATE));
    expect(queries).toHaveLength(3);
  });

  it('are three with every read of Prometheus that is repeated, the rules too', async () => {
    const { source, answers, asked } = liveSite(config);
    let out = 0;
    let most = 0;
    const held: Answer = async (query, signal) => {
      most = Math.max(most, ++out);
      try {
        return await hang(query, signal);
      } finally {
        out -= 1;
      }
    };
    for (const url of [PENDING, QUERY, RANGE, RULES]) answers[url] = held;
    for (const metric of METRICS) {
      source.queryRange({ metric, host: 'c017', ...window }).catch(() => {});
    }
    source.subscribe(() => {});
    source.rules.subscribe(() => {});
    await pass(3 * 60_000);
    for (const url of [PENDING, QUERY, RANGE, RULES]) expect(asked).toContain(url);
    expect(most).toBe(3);
    expect(asked.filter((url) => url === ALERTS)).toHaveLength(19);
  });

  it('wait behind a read that is repeated, which does not fail with them', async () => {
    const { source, asked, ended } = await sixCharts(hang);
    source.rules.subscribe(() => {});
    await pass(READ_TIMEOUT_MS - 1_000);
    expect(asked).not.toContain(RULES);
    await pass(1_000);
    expect(ended).toEqual(Array(6).fill(LATE));
    expect(asked).toContain(RULES);
    expect(source.rules.get()).toMatchObject({ data: expect.any(Array) as unknown, failure: null });
  });

  it('take their turn, each with its own time limit', async () => {
    const answers: (() => void)[] = [];
    const { queries, ended } = await sixCharts((query, signal) =>
      answers.length === 0
        ? new Promise((resolve) => answers.push(() => resolve(json(rangeAnswer))))
        : hang(query, signal)
    );
    await pass(READ_TIMEOUT_MS - 1_000);
    answers[0]!();
    await pass(500);
    expect(ended).toEqual(['answered']);
    expect(queries).toHaveLength(4);
    // Two have used their time up, but Prometheus has answered meanwhile: the last two go out.
    await pass(1_000);
    expect(ended).toEqual(['answered', LATE, LATE]);
    expect(queries).toHaveLength(6);
    await pass(READ_TIMEOUT_MS);
    expect(ended).toEqual(['answered', ...Array<string>(5).fill(LATE)]);
  });

  it('leave with their page, and those of the next one go at once', async () => {
    const { source, queries, ended, page, answering } = await sixCharts(hang);
    page.abort();
    await pass(0);
    expect(ended).toEqual(Array(6).fill('left'));
    expect(queries).toHaveLength(3);
    answering(RANGE, () => json(rangeAnswer));
    const next = await source.queryRange({ metric: 'clusterPowerW', ...window });
    expect(next.points).toHaveLength(3);
  });

  it('end together when the login is refused, and none goes out after', async () => {
    const { source, queries, ended, session } = await sixCharts(hang);
    session.refuse();
    await pass(1_000);
    expect(ended).toEqual(Array(6).fill('Your login is no longer accepted.'));
    expect(queries).toHaveLength(3);
    await expect(source.queryRange({ metric: 'clusterPowerW', ...window })).rejects.toThrow(
      LoginRefused
    );
  });
});

describe('queryAlertsDay', () => {
  it('asks for the 24 hours that end now, to the second', async () => {
    const { source, answering, queries } = await setup();
    answering(RANGE, () =>
      json({
        status: 'success',
        data: {
          resultType: 'matrix',
          result: [{ metric: { severity: 'critical' }, values: [[1_798_005_931, '3']] }],
        },
      })
    );
    const hours = await source.queryAlertsDay({ end: 1_798_005_931_700 });
    expect(queries).toEqual([
      {
        query: alertsDayQuery(config.alerts.ignore),
        start: String(1_798_005_931 - 23 * 3600),
        end: '1798005931',
        step: '3600',
      },
    ]);
    expect(hours.at(-1)).toEqual({
      end: 1_798_005_931_000,
      counts: { critical: 3, warning: 0, info: 0 },
    });
    expect(hours[0]!.counts).toBeNull();
  });

  it('says why Prometheus refuses, and has no error for a day without a series', async () => {
    const { source, answering } = await setup();
    answering(RANGE, () => json(error422, 422));
    await expect(source.queryAlertsDay({ end: window.end })).rejects.toThrow(error422.error);
    answering(RANGE, () => json(NONE));
    expect(await source.queryAlertsDay({ end: window.end })).toHaveLength(24);
  });

  it('is given up with its signal', async () => {
    const { source, answering } = await setup();
    answering(RANGE, hang);
    const page = new AbortController();
    const asked = source.queryAlertsDay({ end: window.end, signal: page.signal });
    page.abort();
    await expect(asked).rejects.toMatchObject({ name: 'AbortError' });
  });
});

describe('queryServicesDay', () => {
  const JOBS = ['alertmanager', 'prometheus_master'];

  it('asks once for every job, over the 48 half hours that end now', async () => {
    const { source, answering, queries } = await setup();
    answering(RANGE, () =>
      json({
        status: 'success',
        data: {
          resultType: 'matrix',
          result: [{ metric: { job: 'alertmanager' }, values: [[1_798_005_931, '0']] }],
        },
      })
    );
    const { end, up } = await source.queryServicesDay({ jobs: JOBS, end: 1_798_005_931_700 });
    expect(queries).toEqual([
      {
        query: servicesDayQuery(JOBS),
        start: String(1_798_005_931 - 47 * 1800),
        end: '1798005931',
        step: '1800',
      },
    ]);
    expect(end).toBe(1_798_005_931_000);
    expect(up.get('alertmanager')!.at(-1)).toBe(false);
    expect(up.has('prometheus_master')).toBe(false);
  });

  it('says why Prometheus refuses, and is given up with its signal', async () => {
    const { source, answering } = await setup();
    answering(RANGE, () => json(error422, 422));
    await expect(source.queryServicesDay({ jobs: JOBS, end: window.end })).rejects.toThrow(
      error422.error
    );
    answering(RANGE, hang);
    const page = new AbortController();
    const asked = source.queryServicesDay({ jobs: JOBS, end: window.end, signal: page.signal });
    page.abort();
    await expect(asked).rejects.toMatchObject({ name: 'AbortError' });
  });
});
