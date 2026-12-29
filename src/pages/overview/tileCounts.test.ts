import { describe, expect, it } from 'vitest';
import type { Host } from '../../data/model';
import { expand } from '../../data/nodeset';
import { makeHost } from '../operations/fixtures/ops';
import { computeOf, infrastructureOf, reachesPercent, type RedRule } from './tileCounts';

const RULE: RedRule = { percent: 5, rack: true, whole: 75 };

const rackName = (i: number) => `r${String(i + 1).padStart(2, '0')}`;

/** `size` nodes of Slurm by racks of 32, c0001 the first of r01; `over` bends each by its place. */
const cluster = (size: number, over: (index: number) => Partial<Host> = () => ({})): Host[] =>
  Array.from({ length: size }, (_, i) =>
    makeHost(`c${String(i + 1).padStart(4, '0')}`, {
      rack: rackName(Math.floor(i / 32)),
      ...over(i),
    })
  );

const DOWN: Partial<Host> = { slurm: 'down', fed: 'error' };
const DRAINED: Partial<Host> = { slurm: 'drain', fed: 'maintenance' };
const SILENT: Partial<Host> = { ...DRAINED, notResponding: true };
const RESUMING: Partial<Host> = { slurm: 'resuming' };
const none: Partial<Host> = {};

/** The first `n`, a rack each in turn: on 14 racks, no rack has more than four of 45. */
const spread =
  (n: number, over: Partial<Host>, racks = 14) =>
  (i: number) =>
    (i % 32) * racks + Math.floor(i / 32) < n ? over : none;
/** The first `n` nodes of a rack, r01 being 1. */
const inRack = (rack: number, n: number, over: Partial<Host>) => (i: number) =>
  Math.floor(i / 32) === rack - 1 && i % 32 < n ? over : none;
/** Each rule in turn, the first that says something. */
const first =
  (...rules: ((i: number) => Partial<Host>)[]) =>
  (i: number) =>
    rules.map((rule) => rule(i)).find((over) => over !== none) ?? none;

const five = (over: Partial<Host>) => (i: number) => (i >= 320 && i < 325 ? over : none);

describe('reachesPercent', () => {
  it.each([
    [22, 448, 5, false],
    [23, 448, 5, true],
    [5, 100, 5, true],
    [0, 0, 5, false],
    [448, 448, 100, true],
  ])('%i of %i, at %i %%: %s', (n, total, percent, expected) => {
    expect(reachesPercent(n, total, percent)).toBe(expected);
  });
});

describe('computeOf', () => {
  it.each<[string, Host[], Partial<RedRule>, boolean]>([
    ['22 of 448 down', cluster(448, spread(22, DOWN)), {}, false],
    ['23 of 448 down', cluster(448, spread(23, DOWN)), {}, true],
    ['44 of 448 down, at 10 %', cluster(448, spread(44, DOWN)), { percent: 10 }, false],
    ['45 of 448 down, at 10 %', cluster(448, spread(45, DOWN)), { percent: 10 }, true],
    ['one of 16 down', cluster(16, inRack(1, 1, DOWN)), {}, false],
    ['two of 16 down', cluster(16, inRack(1, 2, DOWN)), {}, true],
  ])('%s: red %s', (_, hosts, rule, red) => {
    const counts = computeOf(hosts, { ...RULE, ...rule });
    expect(counts.red).toBe(red);
    expect(counts.line).toBe(`${counts.down} out of production`);
    expect(counts.production).toBe(counts.total - counts.down);
  });

  it.each<
    [
      string,
      (i: number) => Partial<Host>,
      Partial<RedRule>,
      boolean,
      string,
      [down: number, drained: number, resuming: number],
    ]
  >([
    ['24 of r05 down', inRack(5, 24, DOWN), {}, false, '24 out of production', [24, 0, 0]],
    ['25 of r05 down', inRack(5, 25, DOWN), {}, true, 'rack r05 is down', [25, 0, 0]],
    [
      '25 of r05 down, with the percentage alone',
      inRack(5, 25, DOWN),
      { rack: false },
      false,
      '25 out of production',
      [25, 0, 0],
    ],
    [
      'r05 and r06 down',
      first(inRack(5, 32, DOWN), inRack(6, 32, DOWN)),
      {},
      true,
      'racks r05, r06 are down',
      [64, 0, 0],
    ],
    [
      'five racks down',
      first(...[5, 6, 7, 8, 9].map((r) => inRack(r, 32, DOWN))),
      {},
      true,
      'racks r05, r06, r07 and 2 more are down',
      [160, 0, 0],
    ],
    [
      'r05 drained by on_fail and silent, 5 others drained that answer',
      first(inRack(5, 32, SILENT), five(DRAINED)),
      {},
      true,
      'rack r05 is down',
      [32, 5, 0],
    ],
    [
      'r05 drained and silent, in maintenance',
      inRack(5, 32, { ...SILENT, packs: { supervision: 'maintenance' } }),
      {},
      false,
      '32 out of production',
      [0, 32, 0],
    ],
    [
      'r05 resuming, 5 others drained',
      first(inRack(5, 32, RESUMING), five(DRAINED)),
      {},
      false,
      '37 out of production',
      [0, 5, 32],
    ],
    [
      '1,200 drained',
      spread(1200, DRAINED, 308),
      {},
      false,
      '1\u00a0200 out of production',
      [0, 1200, 0],
    ],
  ])('of 9,856 nodes, %s', (_, over, rule, red, line, [down, drained, resuming]) => {
    const counts = computeOf(cluster(9856, over), { ...RULE, ...rule });
    expect(counts).toMatchObject({ total: 9856, red, line, down, drained, resuming });
  });

  describe('of nodes that have no rack', () => {
    const slice = (index: number) =>
      index >= 1312 && index < 1344 ? { ...DOWN, rack: null } : none;

    it('names the slice that is down, and calls it no rack', () => {
      expect(computeOf(cluster(9856, slice), RULE)).toMatchObject({
        red: true,
        line: 'c[1313-1344] is down',
      });
    });

    it('names the racks before it', () => {
      const over = first(slice, inRack(5, 32, DOWN));
      expect(computeOf(cluster(9856, over), RULE).line).toBe('rack r05 and c[1313-1344] are down');
    });
  });

  it('is not red for a rack of one host', () => {
    const hosts = [...cluster(447), makeHost('x1', { rack: 'r99', ...DOWN })];
    expect(computeOf(hosts, RULE)).toMatchObject({ red: false, line: '1 out of production' });
  });

  it('counts every host of a rack, those that Slurm does not know too', () => {
    const io = expand('io[01-30]').map((name) => makeHost(name, { rack: 'r99', slurm: null }));
    const nodes = ['x1', 'x2'].map((name) => makeHost(name, { rack: 'r99', ...DOWN }));
    expect(computeOf([...cluster(446), ...nodes, ...io], RULE)).toMatchObject({
      total: 448,
      red: false,
      line: '2 out of production',
    });
  });

  it('is not red for the nodes that someone drained', () => {
    expect(computeOf(cluster(448, spread(30, DRAINED)), RULE)).toMatchObject({
      production: 418,
      drained: 30,
      red: false,
      line: '30 out of production',
    });
  });

  it('splits the nodes in production in those that work and the idle ones', () => {
    const hosts = cluster(448, (i) => ({ slurm: i < 300 ? 'alloc' : i < 363 ? 'mix' : 'idle' }));
    expect(computeOf(hosts, RULE)).toMatchObject({
      production: 448,
      working: 363,
      idle: 85,
      line: 'all in production',
    });
  });

  it('has nothing to count, and no colour, with no node of Slurm', () => {
    const hosts = [makeHost('io01', { slurm: null })];
    expect(computeOf(hosts, RULE)).toMatchObject({ total: 0, production: 0, red: false });
  });
});

describe('infrastructureOf', () => {
  /** 40 hosts that Slurm does not know, `bent` in their state, beside 448 nodes, one of them down. */
  const site = (bent: Record<string, Partial<Host>> = {}) => [
    ...cluster(448, inRack(1, 1, DOWN)),
    ...expand('io[01-24],login[1-4],svc[1-8],mds[1-4]').map((name) =>
      makeHost(name, {
        slurm: null,
        group: name.startsWith('io') ? 'fn_storage' : 'fn_other',
        ...bent[name],
      })
    ),
  ];
  const error = { fed: 'error' } as const;

  it.each<[string, Record<string, Partial<Host>>, Partial<RedRule>, number, boolean, string]>([
    ['all OK', {}, {}, 40, false, 'all OK'],
    ['one in error', { io07: error }, {}, 39, true, 'io07 in error (fn_storage)'],
    [
      'one in error, at 50 %',
      { io07: error },
      { percent: 50 },
      39,
      true,
      'io07 in error (fn_storage)',
    ],
    [
      'one in error, of a group with another name',
      { io07: { ...error, group: 'storage-b' } },
      {},
      39,
      true,
      'io07 in error (storage-b)',
    ],
    [
      'three in error',
      { io07: error, login3: error, svc4: error },
      {},
      37,
      true,
      '3 in error: io07, login3, svc4',
    ],
    [
      'five in error',
      { io07: error, login3: error, svc4: error, svc5: error, mds1: error },
      {},
      35,
      true,
      '5 in error: io07, login3, svc4 and 2 more',
    ],
    [
      'none in error',
      { io07: { fed: 'maintenance' }, login3: { fed: 'unknown' }, svc4: { fed: 'unknown' } },
      {},
      37,
      false,
      '1 in maintenance, 2 in an unknown state',
    ],
    ['one in maintenance', { io07: { fed: 'maintenance' } }, {}, 39, false, '1 in maintenance'],
    [
      'one in error beside others, which it does not hide',
      { io07: error, login3: { fed: 'maintenance' }, svc4: { fed: 'unknown' } },
      {},
      37,
      true,
      'io07 in error (fn_storage). 1 in maintenance, 1 in an unknown state',
    ],
    ['one unknown', { io07: { fed: 'unknown' } }, {}, 39, false, '1 in an unknown state'],
    [
      'a whole rack in error, which keeps its names',
      Object.fromEntries(expand('io[01-04]').map((name) => [name, { ...error, rack: 'r20' }])),
      {},
      36,
      true,
      '4 in error: io01, io02, io03 and 1 more',
    ],
  ])('%s', (_, bent, rule, ok, red, line) => {
    const counts = infrastructureOf(site(bent), true, { ...RULE, ...rule });
    const states = Object.values(bent).map((host) => host.fed);
    const of = (state: Host['fed']) => states.filter((s) => s === state).length;
    expect(counts).toEqual({
      total: 40,
      ok,
      error: of('error'),
      maintenance: of('maintenance'),
      unknown: of('unknown'),
      red,
      line,
      notOk: Object.keys(bent),
    });
  });

  describe('without Slurm, of every host', () => {
    // 15 racks of 32, and one of 8.
    const hosts = (over: (i: number) => Partial<Host>) =>
      cluster(488, (i) => ({ slurm: null, ...over(i) }));

    it.each<[string, Host[], boolean, string]>([
      [
        '24 in error',
        hosts(spread(24, error, 16)),
        false,
        '24 in error: c0001, c0002, c0033 and 21 more',
      ],
      [
        '25 in error',
        hosts(spread(25, error, 16)),
        true,
        '25 in error: c0001, c0002, c0033 and 22 more',
      ],
      ['r05 in error', hosts(inRack(5, 32, error)), true, 'rack r05 is in error. 32 in error'],
      [
        'one of 16 in error',
        cluster(16, (i) => (i === 6 ? error : none)),
        false,
        'c0007 in error (fn_compute)',
      ],
    ])('%s', (_, list, red, line) => {
      expect(infrastructureOf(list, false, RULE)).toMatchObject({
        total: list.length,
        red,
        line,
      });
    });
  });
});
