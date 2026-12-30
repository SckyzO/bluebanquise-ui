import { describe, expect, it } from 'vitest';
import { DEFAULT_ALERT_RULES } from './hostOf';
import type { Reach } from './probeTargets';
import {
  countFailed,
  joinPoints,
  pastText,
  readTrial,
  TrialRefused,
  valueText,
  verdictOf,
  type ProbeQuery,
} from './trial';
import type { PromAnyResponse, PromQueryRangeResponse, PromQueryResponse } from './wire';

type Row = [labels: Record<string, string>, value: string];
const vector = (...rows: Row[]): PromQueryResponse => ({
  status: 'success',
  data: {
    resultType: 'vector',
    result: rows.map(([metric, value]) => ({ metric, value: [1, value] })),
  },
});
const matrix = (...values: [number, string][][]): PromQueryRangeResponse => ({
  status: 'success',
  data: { resultType: 'matrix', result: values.map((v) => ({ metric: {}, values: v })) },
});

const KNOWN = new Set(['g001', 'g002', 'g003', 'c001']);
const read = (answer: PromAnyResponse, hosts = ['g001', 'g002']) =>
  readTrial(answer, hosts, KNOWN, DEFAULT_ALERT_RULES);
const refusal = (answer: PromAnyResponse, hosts?: string[]) => {
  try {
    read(answer, hosts);
  } catch (error) {
    if (error instanceof TrialRefused) return error.message;
    throw error;
  }
  return null;
};
const NO_HOST = 'No series names a host of the inventory.';

describe('readTrial', () => {
  it('gives the value of each chosen host, and the label that names them', () => {
    expect(
      read(vector([{ host: 'g001' }, '57.2'], [{ host: 'g002' }, '+Inf'], [{ host: 'c001' }, '3']))
    ).toEqual({
      label: 'host',
      values: new Map([
        ['g001', 57.2],
        ['g002', Infinity],
      ]),
    });
  });

  it('takes the port off an instance, and a BMC for no host', () => {
    const { label, values } = read(
      vector([{ instance: 'g001:9400' }, '1'], [{ instance: 'g002-bmc:9290' }, '2'])
    );
    expect([label, [...values]]).toEqual(['instance', [['g001', 1]]]);
  });

  it('takes NaN for no value', () => {
    const answer = vector([{ host: 'g001' }, 'NaN'], [{ host: 'g001', gpu: '1' }, '4']);
    expect([...read(answer).values]).toEqual([['g001', 4]]);
  });

  it('refuses nothing for the hosts nobody chose', () => {
    const answer = vector(
      [{ host: 'g001' }, '1'],
      [{ host: 'g003', gpu: '0' }, '1'],
      [{ host: 'g003', gpu: '1' }, '1'],
      [{ instance: 'c001:9100' }, '1']
    );
    expect([...read(answer).values]).toEqual([['g001', 1]]);
  });

  it('gives no value for an empty answer, or one with the other hosts only', () => {
    for (const answer of [vector(), vector([{ host: 'c001' }, '1'])]) {
      expect(read(answer)).toEqual({ label: null, values: new Map() });
    }
  });

  it('reads a chosen host that the inventory does not have', () => {
    expect([...read(vector([{ host: 'x9' }, '1']), ['x9']).values]).toEqual([['x9', 1]]);
  });

  it.each<[string, PromAnyResponse, string]>([
    ['a scalar', { status: 'success', data: { resultType: 'scalar', result: [1, '1'] } }, NO_HOST],
    ['a string', { status: 'success', data: { resultType: 'string', result: [1, 'a'] } }, NO_HOST],
    ['a value with no label', vector([{}, '1']), NO_HOST],
    ['hosts of nobody', vector([{ host: 'mars' }, '1'], [{ instance: 'g001-bmc' }, '1']), NO_HOST],
    ['a range', matrix(), 'This query gives a range. Wrap it, for example in max_over_time(…).'],
    [
      'several values for a host',
      vector([{ host: 'g001', gpu: '0' }, '1'], [{ host: 'g001', gpu: '1' }, '2']),
      'Several values for g001. Keep one for each host, with max by (host) (…).',
    ],
    [
      'several values, by another label',
      vector([{ node: 'g001', gpu: '0' }, '1'], [{ node: 'g001', gpu: '1' }, '2']),
      'Several values for g001. Keep one for each host, with max by (node) (…).',
    ],
    [
      'two ports',
      vector([{ instance: 'g001:9100' }, '1'], [{ instance: 'g001:9400' }, '2']),
      'Several values for g001, from several ports. Keep one port, for example with instance=~".*:9100".',
    ],
    [
      'two values of one port',
      vector(
        [{ instance: 'g001:9400', gpu: '0' }, '1'],
        [{ instance: 'g001:9400', gpu: '1' }, '2']
      ),
      'Several values for g001. Keep one for each host, with max by (instance) (…).',
    ],
    [
      'histograms',
      {
        status: 'success',
        data: {
          resultType: 'vector',
          result: [{ metric: { host: 'g001' }, histogram: [1, { count: '1', sum: '2' }] }],
        },
      },
      'This query gives histograms. Take a number out of them, for example with histogram_quantile(…).',
    ],
    [
      'two labels',
      vector([{ instance: 'g001:9100' }, '1'], [{ host: 'g002' }, '2']),
      'Some series name their host by host, others by instance. Keep one label, with max by (host) (…).',
    ],
  ])('refuses %s', (_, answer, message) => {
    expect(refusal(answer)).toBe(message);
  });
});

describe('the past', () => {
  it('joins the lots by the highest value, or the lowest, in time order', () => {
    const lots = [
      matrix([
        [1800, '5'],
        [3600, '9'],
      ]),
      matrix([
        [0, '1'],
        [1800, '7'],
        [3600, 'NaN'],
      ]),
      matrix(),
    ];
    expect(joinPoints(lots, 'above')).toEqual([
      [0, 1],
      [1_800_000, 7],
      [3_600_000, 9],
    ]);
    expect(joinPoints(lots, 'below')[1]).toEqual([1_800_000, 5]);
  });

  it('adds up the series of a host, and leaves the others out', () => {
    const answer = vector(
      [{ instance: 'g001:9100', job: 'a' }, '2'],
      [{ instance: 'g001:9100', job: 'b' }, '3'],
      [{ instance: 'g003:9100' }, '9']
    );
    expect([...countFailed(answer, ['g001', 'g002'], 'instance')]).toEqual([['g001', 5]]);
  });

  it.each([
    [64, [], null, 'The highest of the 64 hosts, over the last 7 days. No pass would have failed.'],
    [
      64,
      [4, 5, 3],
      null,
      'The highest of the 64 hosts, over the last 7 days. 12 passes would have failed, on 3 hosts.',
    ],
    [
      2,
      [1],
      '26 Dec',
      'The highest of the 2 hosts, since 26 Dec. 1 pass would have failed, on 1 host.',
    ],
    [1, [], null, 'The value of h1, over the last 7 days. No pass would have failed.'],
  ])('says it in words: %i hosts, %j', (count, failed, since, text) => {
    const hosts = Array.from({ length: count }, (_, i) => `h${i + 1}`);
    const byHost = new Map(failed.map((n, i) => [hosts[i]!, n]));
    expect(pastText('above', hosts, byHost, since)).toBe(text);
  });

  it('names the lowest for below', () => {
    expect(pastText('below', ['a', 'b'], new Map(), null)).toMatch(/^The lowest of the 2 hosts,/);
  });
});

const names = (n: number, letter = 'g') =>
  Array.from({ length: n }, (_, i) => `${letter}${String(i + 1).padStart(3, '0')}`);
const reach = (hosts: string[], drained: Reach['drained']): Reach => ({
  hosts,
  missing: [],
  nodes: hosts,
  drained,
});
const drains = (hosts: string[]) => reach(hosts, { hosts, by: ['fn_gpu'], unread: [] });
const TEMP: ProbeQuery = { query: 'DCGM_FI_DEV_MEMORY_TEMP_CELSIUS', side: 'above', threshold: 95 };
const LOAD: ProbeQuery = { query: 'node_load1', side: 'above', threshold: 60 };
const now = (values: [string, number][]) => ({ label: 'host', values: new Map(values) });
const all = (hosts: string[], value: number) =>
  now(hosts.map((host): [string, number] => [host, value]));
const NONE: ReadonlySet<string> = new Set();

describe('verdictOf', () => {
  const g64 = names(64);

  it('says that no host would fail, and the highest value', () => {
    const values = all(g64, 50);
    values.values.set('g002', 57.04);
    expect(verdictOf(TEMP, values, drains(g64), NONE)).toEqual({
      intent: 'success',
      lines: ['No host would fail. 64 of 64 have a value. The highest now is g002, at 57.'],
      failing: [],
      missing: [],
    });
    const below = verdictOf({ ...TEMP, side: 'below', threshold: 5 }, values, drains(g64), NONE);
    expect(below.lines[0]).toContain('The lowest now is g001, at 50.');
  });

  it('names the hosts with no value', () => {
    const missing = ['g013', 'g020', 'g041'];
    const values = all(
      g64.filter((h) => !missing.includes(h)),
      50
    );
    expect(verdictOf(TEMP, values, drains(g64), NONE)).toMatchObject({
      intent: 'success',
      lines: [
        'No host would fail. 61 of 64 have a value. The highest now is g001, at 50.',
        'Not checked on 3 hosts: g[013,020,041].',
      ],
      missing,
    });
  });

  it('cuts a long list of hosts with no value', () => {
    const { lines } = verdictOf(TEMP, all(['g001'], 5), drains(g64), NONE);
    expect(lines).toEqual([
      'No host would fail. 1 of 64 has a value. The highest now is g001, at 5.',
      'Not checked on 63 hosts: g[002-010] and 54 more.',
    ]);
  });

  it.each([
    [2, 'No value for these hosts: the probe would be Not checked on all of them.'],
    [1, 'No value for this host: the probe would be Not checked on it.'],
  ])('says that none of %i has a value', (n, line) => {
    expect(verdictOf(TEMP, now([]), drains(names(n)), NONE)).toMatchObject({
      intent: 'warning',
      lines: [line],
      failing: [],
      missing: names(n),
    });
  });

  it('fails above or below the threshold, not at it', () => {
    const values = now([
      ['g001', 94],
      ['g002', 95],
      ['g003', Infinity],
    ]);
    const three = drains(names(3));
    expect(verdictOf(TEMP, values, three, NONE).failing).toEqual(['g003']);
    expect(verdictOf({ ...TEMP, side: 'below' }, values, three, NONE).failing).toEqual(['g001']);
  });

  const c384 = names(384, 'c');
  const busy = now(c384.map((host, i): [string, number] => [host, i < 317 ? 64 : 2]));
  const failing = c384.slice(0, 317);

  it.each<[string, Reach['drained'], string]>([
    ['all of them', { hosts: c384, by: ['fn_compute'], unread: [] }, 'and Slurm would drain them.'],
    [
      '12 of them',
      { hosts: failing.slice(0, 12), by: ['x'], unread: [] },
      'and Slurm would drain 12 of them.',
    ],
    ['none', { hosts: [], by: [], unread: [] }, 'and go in error.'],
    [
      'none that BBUI sees',
      { hosts: [], by: [], unread: ['x'] },
      'and go in error: BBUI cannot see whether Slurm would drain them.',
    ],
    ['nobody knows', null, 'and BBUI cannot see whether Slurm would drain them.'],
  ])('says what a failure does: drained, %s', (_, drained, end) => {
    const verdict = verdictOf({ ...TEMP, threshold: 60 }, busy, reach(c384, drained), NONE);
    expect(verdict).toMatchObject({ intent: 'danger', failing });
    expect(verdict.lines).toEqual([`317 of 384 hosts would fail now, ${end}`]);
  });

  it('does not count as sure what it cannot see', () => {
    const two = ['a', 'b'];
    const end = (over: Partial<Reach>, hosts = two) =>
      verdictOf(TEMP, all(hosts, 96), { ...drains(hosts), ...over }, NONE).lines[0]!.replace(
        /^.* fail now, /,
        ''
      );
    // The command of b's group is one that BBUI cannot read.
    expect(end({ drained: { hosts: ['a'], by: ['g1'], unread: ['g2'] } })).toBe(
      'and Slurm would drain at least 1 of them.'
    );
    // b is in no host list.
    const missing = ['b'];
    expect(end({ missing, drained: { hosts: ['a'], by: ['g1'], unread: [] } })).toBe(
      'and Slurm would drain at least 1 of them.'
    );
    const none = { hosts: [], by: [], unread: [] };
    expect(end({ missing, drained: none })).toBe(
      'and go in error: BBUI cannot see whether Slurm would drain them.'
    );
    // Nor does it doubt for a host that would not fail.
    expect(end({ missing: ['z'], drained: none })).toBe('and go in error.');
  });

  it('speaks of one host', () => {
    const one = verdictOf(LOAD, all(['g001'], 64), drains(['g001']), new Set(['g001']));
    expect(one.lines).toEqual([
      '1 of 1 host would fail now, and Slurm would drain it.',
      'It is busy, not broken: a high load or a full memory is normal while jobs run.',
    ]);
    const kept = reach(['g001'], { hosts: [], by: [], unread: [] });
    expect(verdictOf(TEMP, all(['g001'], 96), kept, NONE).lines).toEqual([
      '1 of 1 host would fail now, and goes in error.',
    ]);
  });

  const ALL_BUSY =
    'They are busy, not broken: a high load or a full memory is normal while jobs run.';
  const lineOf = (q: Partial<ProbeQuery>, running: string[]) =>
    verdictOf({ ...LOAD, ...q }, busy, drains(c384), new Set(running)).lines[1];

  it.each([
    'node_load1',
    'node_cpu_seconds_total',
    'instance:node_memory_used:percent',
    'DCGM_FI_DEV_GPU_UTIL_RATIO',
    '1 - node_memory_MemAvailable_bytes / node_memory_MemTotal_bytes',
  ])('says that hosts are busy for %s', (query) => {
    expect(lineOf({ query }, failing)).toBe(ALL_BUSY);
    expect(lineOf({ query }, failing.slice(5))).toBe(
      '312 of them run jobs: a high load or a full memory is normal there.'
    );
    expect(lineOf({ query }, [])).toBeUndefined();
  });

  it.each([
    'DCGM_FI_DEV_MEMORY_TEMP_CELSIUS',
    'node_hwmon_temp_celsius{sensor="cpu_usage"} # node_load1',
    'instance:node_memory_swap_usage:percent',
    'node_cpu_core_throttles_total',
    // High when the memory is free.
    'node_memory_MemAvailable_bytes',
  ])('does not for %s', (query) => {
    expect(lineOf({ query }, failing)).toBeUndefined();
  });

  it('says it below a threshold for what is left, not for what is used', () => {
    const below = (query: string) =>
      verdictOf({ query, side: 'below', threshold: 80 }, busy, drains(c384), new Set(c384))
        .lines[1];
    expect(below('node_memory_MemAvailable_bytes')).toBe(ALL_BUSY);
    expect(below('node_load1')).toBeUndefined();
  });
});

describe('valueText', () => {
  it.each([
    [57, '57'],
    [57.38, '57.4'],
    [-3.21, '-3.2'],
    [0.95312, '0.953'],
    [0, '0'],
    [0.00001, '1.00e-5'],
    [80_123_456.7, '80\u00a0123\u00a0457'],
    [Infinity, '+Inf'],
    [-Infinity, '-Inf'],
  ])('writes %d as %s', (value, text) => {
    expect(valueText(value)).toBe(text);
  });
});
