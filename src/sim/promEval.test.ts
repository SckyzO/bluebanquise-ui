import { describe, expect, it } from 'vitest';
import { GPU_SERIES, HOST_SERIES, NODE_TEMPERATURE } from '../data/promql';
import { NO_BMC } from './operation';
import { demoPast, demoValues, demoVector } from './promEval';
import { rangeMatrix } from './serialize/metrics';
import { gpuRangeMatrix } from './serialize/gpus';
import { sampleMetrics } from './metrics';
import { createWorld, host } from './world';

const NOW = Date.UTC(2026, 11, 11, 9, 0, 0);
const at = () => createWorld(NOW);
const REFUSED = 'The demo reads a single series, or max by (host) of it.';

/** The last point of an answer of the charts. */
const last = (answer: ReturnType<typeof rangeMatrix>) =>
  answer.data.result.map(({ values }) => Number(values.at(-1)![1]));

describe('demoVector', () => {
  it('answers as Prometheus does: the name and the labels of a series, the host alone for max by', () => {
    const w = at();
    const metricOf = (query: string) =>
      demoVector(w, query, NOW, [host(w, 'g042')]).data.result.map((r) => r.metric);
    expect(metricOf('node_load1')).toEqual([
      expect.objectContaining({ __name__: 'node_load1', host: 'g042', instance: 'g042:9100' }),
    ]);
    expect(metricOf(GPU_SERIES.gpuTemperature.name).map((m) => m.gpu)).toEqual([
      '0',
      '1',
      '2',
      '3',
    ]);
    expect(metricOf('max by (host) (node_load1)')).toEqual([{ host: 'g042' }]);
  });
});

describe('demoPast', () => {
  const past = (w: ReturnType<typeof at>, query: string, threshold: number, names: string[]) => {
    const work = demoPast(
      w,
      { query, side: threshold < 0 ? 'below' : 'above', threshold: Math.abs(threshold) },
      w.now,
      names.map((name) => host(w, name))
    );
    for (;;) {
      const step = work.next();
      if (step.done) return step.value;
    }
  };

  it('draws the highest of the hosts, the lowest for below, as their charts do', () => {
    const w = at();
    const names = ['c001', 'c002'];
    const window = { start: NOW - 7 * 86_400_000, end: NOW, stepMs: 1_800_000 };
    const charts = names.map((name) =>
      rangeMatrix(w, { metric: 'temperature', host: name, ...window }).data.result[0]!.values.map(
        ([, v]) => Number(v)
      )
    );
    for (const [threshold, pick] of [
      [55, Math.max],
      [-55, Math.min],
    ] as const) {
      const { points, failed } = past(w, HOST_SERIES.temperature, threshold, names);
      const [series] = points.data.result;
      expect(series!.values).toHaveLength(336);
      series!.values.forEach(([, v], i) =>
        expect(Number(v)).toBeCloseTo(pick(...charts.map((c) => c[i]!)), 2)
      );
      const counts = charts.map((c) => c.filter((v) => (threshold > 0 ? v > 55 : v < 55)).length);
      const counted = failed.data.result.map(({ metric, value }) => [metric.host, value[1]]);
      expect(counted).toEqual(
        names.map((name, i) => [name, String(counts[i])]).filter(([, n]) => n !== '0')
      );
    }
  });

  it('counts a pass of a host once, however many of its GPUs are over', () => {
    const w = at();
    const { failed } = past(w, `max by (host) (${GPU_SERIES.gpuTemperature.name})`, 10, ['g042']);
    expect(failed.data.result).toEqual([{ metric: { host: 'g042' }, value: [NOW / 1000, '336'] }]);
  });

  it('has no value while a host had no power, and keeps those of before', () => {
    const w = at();
    const g001 = host(w, 'g001');
    g001.power = { state: 'off', detail: '' };
    w.now += 5000;
    sampleMetrics(w, w.now);
    w.now = NOW + 1_800_000;
    // The samples of half an hour later: all of them without power.
    for (let t = NOW + 10_000; t <= w.now; t += 5000) sampleMetrics(w, t);
    const { points, failed } = past(w, 'node_load1', -1, ['g001']);
    expect(failed.data.result).toEqual([]);
    expect(points.data.result[0]!.values.at(-1)![0]).toBeLessThan(w.now / 1000);
    // Its BMC still answers.
    const power = past(w, HOST_SERIES.powerW, 1e6, ['g001']).points.data.result[0]!.values;
    expect(power.at(-1)![0]).toBe(w.now / 1000);
  });
});

describe('demoValues', () => {
  it('gives the value of each host that has the series, as its chart shows it', () => {
    const w = at();
    const values = demoValues(w, HOST_SERIES.temperature, NOW);
    expect(values.size).toBe(w.hosts.filter((h) => h.power.state !== 'off').length);
    const range = { start: NOW - 60_000, end: NOW, stepMs: 5000 };
    for (const name of ['c001', 'g042', 'mg1']) {
      const [shown] = last(rangeMatrix(w, { metric: 'temperature', host: name, ...range }));
      expect(values.get(name), name).toEqual([expect.closeTo(shown, 2)]);
    }
  });

  it('gives one value for each GPU, or the highest of them by host', () => {
    const w = at();
    const series = GPU_SERIES.gpuMemoryTemperature.name;
    const range = { start: NOW - 60_000, end: NOW, stepMs: 5000 };
    const shown = last(
      gpuRangeMatrix(w, { metric: 'gpuMemoryTemperature', host: 'g042', ...range })
    );
    const each = demoValues(w, series, NOW);
    expect(each.size).toBe(64);
    expect(each.get('g042')).toEqual(shown.map((v) => expect.closeTo(v, 2) as number));
    expect(demoValues(w, `max by (host) (${series})`, NOW).get('g042')).toEqual([
      Math.max(...each.get('g042')!),
    ]);
  });

  it('gives a series in its own unit, not in the one of its chart', () => {
    const w = at();
    for (const v of demoValues(w, GPU_SERIES.gpuUtilization.name, NOW).get('g042')!) {
      expect(v).toBeLessThanOrEqual(1);
    }
    for (const v of demoValues(w, GPU_SERIES.gpuSmClock.name, NOW).get('g042')!) {
      expect(v).toBeGreaterThan(1e8);
    }
  });

  it.each([
    ['{host="g042"}', ['g042']],
    ['{host=~"g04[12]"}', ['g041', 'g042']],
    ['{rack="r99"}', []],
    ['{instance="g042:9100", chip="platform_coretemp_0"}', ['g042']],
    ['{host="g042",chip!~"platform_.*"}', []],
    ['{ }', null],
    [' { host = "g042" , } ', ['g042']],
  ])('reads the matchers %s', (matchers, hosts) => {
    const w = at();
    for (const query of [
      `${HOST_SERIES.temperature}${matchers}`,
      ` max by(host)( ${HOST_SERIES.temperature}${matchers} ) `,
    ]) {
      const found = [...demoValues(w, query, NOW).keys()];
      if (hosts === null) expect(found.length, query).toBeGreaterThan(400);
      else expect(found, query).toEqual(hosts);
    }
  });

  it('names the target of the exporter that gives the series', () => {
    const w = at();
    const hostsOf = (query: string) => [...demoValues(w, query, NOW).keys()];
    expect(hostsOf(`${HOST_SERIES.powerW}{instance="g042-bmc"}`)).toEqual(['g042']);
    expect(hostsOf(`${GPU_SERIES.gpuPowerW.name}{instance="g042:9400"}`)).toEqual(['g042']);
    expect(demoValues(w, `${GPU_SERIES.gpuPowerW.name}{gpu="2"}`, NOW).get('g042')).toHaveLength(1);
  });

  it('reads the hosts it is given, and no other', () => {
    const w = at();
    expect([...demoValues(w, HOST_SERIES.temperature, NOW, [host(w, 'g013')]).keys()]).toEqual([
      'g013',
    ]);
  });

  it('has no value for a host that boots, or has no power, but for its BMC', () => {
    const w = at();
    const down = [
      ['g001', () => (host(w, 'g001').upAt = NOW + 1000)],
      ['g002', () => (host(w, 'g002').power = { state: 'off', detail: '' })],
      ['g003', () => (host(w, 'g003').power = { state: 'bmc', detail: NO_BMC, lost: true })],
    ] as const;
    for (const [, change] of down) change();
    for (const series of [HOST_SERIES.temperature, GPU_SERIES.gpuTemperature.name]) {
      const values = demoValues(w, series, NOW);
      for (const [name] of down) expect(values.has(name), `${series} of ${name}`).toBe(false);
      expect(values.has('g004')).toBe(true);
    }
    expect(demoValues(w, HOST_SERIES.powerW, NOW).has('g002')).toBe(true);
  });

  it('takes a sample that is not a number for no value', () => {
    const w = at();
    host(w, 'g005').power = { state: 'bmc', detail: NO_BMC };
    w.now += 5000;
    sampleMetrics(w, w.now);
    expect(demoValues(w, HOST_SERIES.powerW, w.now).has('g005')).toBe(false);
    expect(demoValues(w, HOST_SERIES.temperature, w.now).has('g005')).toBe(true);
  });

  it('reads the query of the demo on every GPU host', () => {
    const values = demoValues(at(), NODE_TEMPERATURE, NOW);
    for (let i = 1; i <= 64; i++) {
      const [v, ...others] = values.get(`g${String(i).padStart(3, '0')}`)!;
      expect(others).toEqual([]);
      expect(v).toBeLessThan(65);
    }
  });

  it.each([
    '',
    'up',
    'node_load5',
    '42',
    'max(node_load1)',
    'sum by (host) (node_load1)',
    'max by (instance) (node_load1)',
    'max by (host) (node_load1) > 5',
    'max by (host) (node_load1) or max by (host) (node_load1)',
    'node_load1 > 5',
    'node_load1[5m]',
    'node_load1 offset 5m',
    'node_load1 # a comment',
    'node_load1{host="a"} or node_load1{host="b"}',
    'node_load1{host}',
    'node_load1{host=g042}',
    'node_load1{host=~"("}',
    'node_load1{__name__="node_load1"}',
    'node_load1{host=~"(?!c).*"}',
    'node_load1{host=~"g(?<=g).*"}',
    String.raw`node_load1{host=~"(.)\\1.*"}`,
    String.raw`node_load1{host!~"\\u0063.*"}`,
    'node_load1{host=~"[^]*"}',
    '{host="g042"}',
    'toString',
  ])('refuses %s', (query) => {
    expect(() => demoValues(at(), query, NOW)).toThrow(REFUSED);
  });
});
