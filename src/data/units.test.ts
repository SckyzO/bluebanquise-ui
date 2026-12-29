import { describe, expect, it } from 'vitest';
import { makeHost, makeHosts } from '../pages/operations/fixtures/ops';
import type { Host } from './model';
import { isNodeDown, isWhole, unitsOf } from './units';

const names = (hosts: Host[]) => unitsOf(hosts).map(({ name }) => name);

describe('unitsOf', () => {
  it('gives the racks, then the hosts with no rack by slices of 32', () => {
    const hosts = [
      ...makeHosts('c[065-100]'),
      ...makeHosts('c[001-032]', { rack: 'r01' }),
      ...makeHosts('c[033-064]', { rack: 'r02' }),
    ];
    const units = unitsOf(hosts);
    expect(units.map(({ kind, name, hosts: h }) => [kind, name, h.length])).toEqual([
      ['rack', 'r01', 32],
      ['rack', 'r02', 32],
      ['slice', 'c[065-096]', 32],
      ['slice', 'c[097-100]', 4],
    ]);
  });

  it('puts r9 before r10, and c9 before c10', () => {
    expect(names([makeHost('a1', { rack: 'r10' }), makeHost('a2', { rack: 'r9' })])).toEqual([
      'r9',
      'r10',
    ]);
    // 33 names, not in order: the last one is alone.
    const hosts = makeHosts('c[1-33]').reverse();
    expect(names(hosts)).toEqual(['c[1-9],c[10-32]', 'c33']);
  });

  it('ends a slice with its island', () => {
    const hosts = [
      ...makeHosts('c[101-200]', { island: 'Iceberg 3' }),
      ...makeHosts('c[001-100]', { island: 'Iceberg 2' }),
    ];
    expect(names(hosts).slice(3, 5)).toEqual(['c[097-100]', 'c[101-132]']);
  });

  it.each([
    ['its function group', 'fn_gpu'],
    ['the letters of its names', 'fn_compute'],
  ])('ends a slice with %s, without an island', (_, group) => {
    const hosts = [...makeHosts('c[001-100]'), ...makeHosts('g[001-028]', { group })];
    expect(names(hosts).slice(3)).toEqual(['c[097-100]', 'g[001-028]']);
  });

  it('sorts by island, then by function group, before the names', () => {
    // Every other name of a run is in the other island, then in the other group.
    const every = (over: (i: number) => Partial<Host>) =>
      makeHosts('n[01-80]').map((host, i) => ({ ...host, ...over(i) }));
    const sizes = (hosts: Host[]) => unitsOf(hosts).map((unit) => unit.hosts.length);
    const islands = every((i) => ({ island: i % 2 === 0 ? 'Island 1' : 'Island 2' }));
    expect(sizes(islands)).toEqual([32, 8, 32, 8]);
    const groups = every((i) => ({ group: i % 2 === 0 ? 'fn_compute' : 'fn_gpu' }));
    expect(sizes(groups)).toEqual([32, 8, 32, 8]);
    expect(unitsOf(groups)[1]!.name).toBe('n[65,67,69,71,73,75,77,79]');
    // In an island as well.
    expect(sizes(groups.map((h) => ({ ...h, island: 'Island 1' })))).toEqual([32, 8, 32, 8]);
  });

  it('puts the islands before the hosts that have none, and leaves the list as it was', () => {
    const hosts = [makeHost('a1'), makeHost('z1', { island: 'Island 1' })];
    expect(names(hosts)).toEqual(['z1', 'a1']);
    expect(hosts.map((h) => h.name)).toEqual(['a1', 'z1']);
  });

  it('gives none for no host', () => {
    expect(unitsOf([])).toEqual([]);
  });
});

describe('isWhole', () => {
  it.each([
    [24, 32, 75, false],
    [25, 32, 75, true],
    [1, 1, 75, false],
    [2, 2, 99, true],
    [1, 2, 50, false],
  ])('%i of %i, past %i %%: %s', (n, size, percent, expected) => {
    expect(isWhole(n, size, percent)).toBe(expected);
  });
});

describe('isNodeDown', () => {
  const maintenance = { supervision: 'maintenance' } as const;
  it.each<[string, Partial<Host>, boolean]>([
    ['down', { slurm: 'down' }, true],
    ['down, in maintenance', { slurm: 'down', packs: maintenance }, true],
    ['drained', { slurm: 'drain' }, false],
    ['drained and silent', { slurm: 'drain', notResponding: true }, true],
    [
      'drained, silent and in maintenance',
      { slurm: 'drain', notResponding: true, packs: maintenance },
      false,
    ],
    ['resuming', { slurm: 'resuming' }, false],
    ['idle', { slurm: 'idle' }, false],
    ['not of Slurm', { slurm: null }, false],
  ])('of a node %s', (_, over, expected) => {
    expect(isNodeDown(makeHost('c001', over))).toBe(expected);
  });
});
