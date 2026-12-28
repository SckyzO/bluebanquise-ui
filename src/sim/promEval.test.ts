import { describe, expect, it } from 'vitest';
import { GPU_SERIES, HOST_SERIES, NODE_TEMPERATURE } from '../data/promql';
import { NO_BMC } from './operation';
import { demoValues } from './promEval';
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
    '{host="g042"}',
    'toString',
  ])('refuses %s', (query) => {
    expect(() => demoValues(at(), query, NOW)).toThrow(REFUSED);
  });
});
