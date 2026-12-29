import { describe, expect, it } from 'vitest';
import type { Host } from '../../data/model';
import { makeHost, makeHosts } from '../../pages/operations/fixtures/ops';
import { zonesOf } from './zones';

/** A line as its label and the names of its tiles. */
const lines = (hosts: Host[], groups?: string[]) =>
  zonesOf(hosts, groups).zones.map((z) => [z.label, z.units.map((u) => u.name)]);

const racked = (nodeset: string, rack: string, over: Partial<Host> = {}) =>
  makeHosts(nodeset, { rack, ...over });

// Hosts that Slurm does not know.
const unknownToSlurm = (nodeset: string, group: string, over: Partial<Host> = {}) =>
  makeHosts(nodeset, { group, slurm: null, ...over });

const icebergs = () => [
  ...makeHosts('c[101-200]', { island: 'Iceberg 3' }),
  ...makeHosts('c[001-100]', { island: 'Iceberg 2' }),
];

describe('zonesOf', () => {
  it('draws a line per island, its racks on it', () => {
    const hosts = [
      ...racked('c[065-096]', 'r301', { island: 'Iceberg 3' }),
      ...racked('c[033-064]', 'r202', { island: 'Iceberg 2' }),
      ...racked('c[001-032]', 'r201', { island: 'Iceberg 2' }),
    ];
    expect(lines(hosts)).toEqual([
      ['Iceberg 2', ['r201', 'r202']],
      ['Iceberg 3', ['r301']],
    ]);
    expect(zonesOf(hosts).zones.map((z) => z.hosts)).toEqual([64, 32]);
  });

  it('draws a line per function group without an island', () => {
    expect(lines(racked('c[001-032]', 'r201'))).toEqual([['fn_compute', ['r201']]]);
  });

  it('cuts the hosts with no rack in the line of their island', () => {
    const [second, third] = lines(icebergs());
    expect(second![0]).toBe('Iceberg 2');
    expect((second![1] as string[]).at(-1)).toBe('c[097-100]');
    expect(third![0]).toBe('Iceberg 3');
    expect((third![1] as string[])[0]).toBe('c[101-132]');
    const [slice] = zonesOf(icebergs()).zones[0]!.units.slice(-1);
    expect([slice!.kind, slice!.size]).toEqual(['slice', 4]);
  });

  it('never mixes two function groups in a slice of one island', () => {
    const island = 'Iceberg 2';
    const hosts = [
      ...makeHosts('c[001-004]', { island }),
      ...makeHosts('c[005-008]', { island, group: 'fn_gpu' }),
    ];
    expect(lines(hosts)).toEqual([[island, ['c[001-004]', 'c[005-008]']]]);
  });

  it('puts Iceberg 9 before Iceberg 10', () => {
    const hosts = [
      ...racked('c[001-032]', 'r1', { island: 'Iceberg 10' }),
      ...racked('c[033-064]', 'r2', { island: 'Iceberg 9' }),
    ];
    expect(lines(hosts).map(([label]) => label)).toEqual(['Iceberg 9', 'Iceberg 10']);
  });

  it('keeps a rack of two islands whole, in the first', () => {
    const hosts = [
      ...racked('c[001-020]', 'r05', { island: 'Iceberg 3' }),
      ...racked('c[021-032]', 'r05', { island: 'Iceberg 2' }),
    ];
    expect(lines(hosts)).toEqual([['Iceberg 2', ['r05']]]);
    expect(zonesOf(hosts).zones[0]!.units[0]!.hosts).toHaveLength(32);
  });

  it('puts the slices of an island after its racks', () => {
    const island = 'Iceberg 2';
    const hosts = [
      ...makeHosts('c[400-410]', { island }),
      ...racked('c[001-032]', 'r201', { island }),
    ];
    expect(lines(hosts)).toEqual([[island, ['r201', 'c[400-410]']]]);
  });

  it('gives the hosts of no island a line of their group, after the islands', () => {
    const hosts = [...makeHosts('g[001-028]', { group: 'fn_gpu' }), ...icebergs()];
    expect(lines(hosts).map(([label]) => label)).toEqual(['Iceberg 2', 'Iceberg 3', 'fn_gpu']);
  });

  it('keeps marks for what Slurm does not know, and no line for an island of them alone', () => {
    const hosts = [
      ...unknownToSlurm('mg[1-8]', 'fn_management', { island: 'Iceberg 1' }),
      ...unknownToSlurm('io[01-88]', 'fn_storage', { island: 'Iceberg 1' }),
    ];
    expect(zonesOf(hosts)).toEqual({ zones: [], marks: ['fn_storage', 'fn_management'] });
  });

  it.each([
    ['of its own', null],
    ['in the rack', 'r201'],
  ])('counts on a line the nodes it draws, with a host of marks %s', (_, rack) => {
    const island = 'Iceberg 2';
    const hosts = [
      ...racked('c[001-032]', 'r201', { island }),
      ...unknownToSlurm('mg2', 'fn_management', { island, rack }),
    ];
    const { zones, marks } = zonesOf(hosts);
    expect(zones.map((z) => [z.label, z.hosts])).toEqual([[island, 32]]);
    // The rack has every host that the inventory puts in it, drawn or not.
    expect(zones[0]!.units[0]!.size).toBe(rack === null ? 32 : 33);
    expect(marks).toEqual(['fn_management']);
  });

  it.each([
    [200, ['fn_storage'], []],
    [201, [], ['fn_storage']],
  ])('keeps marks for a group out of Slurm of up to 200 hosts: %i', (count, marks, labels) => {
    const result = zonesOf(unknownToSlurm(`io[001-${count}]`, 'fn_storage'));
    expect(result.marks).toEqual(marks);
    expect(result.zones.map((z) => z.label)).toEqual(labels);
  });

  it('cuts the large groups of a site without Slurm, and keeps marks for the others', () => {
    const hosts = [
      ...unknownToSlurm('c[001-384]', 'fn_compute'),
      ...unknownToSlurm('g[001-096]', 'fn_gpu'),
      ...unknownToSlurm('mg[1-8]', 'fn_management'),
    ];
    const { zones, marks } = zonesOf(hosts);
    expect(zones.map((z) => [z.label, z.hosts])).toEqual([['fn_compute', 384]]);
    expect(marks).toEqual(['fn_gpu', 'fn_management']);
  });

  it('draws a group of Slurm nodes on a line, whatever its size', () => {
    const result = zonesOf(makeHosts('bm[01-64]', { group: 'fn_bigmem' }));
    expect(result.zones.map((z) => z.label)).toEqual(['fn_bigmem']);
    expect(result.marks).toEqual([]);
  });

  it.each([
    ['last', (known: Host[], other: Host[]) => [...known, ...other]],
    ['first', (known: Host[], other: Host[]) => [...other, ...known]],
  ])('draws a group whole on a line, its host out of Slurm %s', (_, inOrder) => {
    const group = 'fn_login';
    const hosts = inOrder(makeHosts('login[1-3]', { group }), unknownToSlurm('login4', group));
    const { zones, marks } = zonesOf(hosts);
    expect(zones.map((z) => [z.label, z.hosts])).toEqual([[group, 4]]);
    expect(marks).toEqual([]);
  });

  it('narrows to the groups asked, and leaves the size of a rack alone', () => {
    const hosts = [
      ...racked('c[001-016]', 'r01'),
      ...racked('g[001-016]', 'r01', { group: 'fn_gpu' }),
      ...racked('c[017-048]', 'r02'),
      ...unknownToSlurm('mg[1-2]', 'fn_management'),
    ];
    const { zones, marks } = zonesOf(hosts, ['fn_gpu']);
    expect(zones).toHaveLength(1);
    expect(zones[0]!.hosts).toBe(16);
    expect(zones[0]!.units.map((u) => [u.name, u.hosts.length, u.size])).toEqual([['r01', 16, 32]]);
    expect(marks).toEqual([]);
    expect(zonesOf(hosts, ['fn_management'])).toEqual({ zones: [], marks: ['fn_management'] });
  });

  it('gives the same answer back for the same hosts and groups', () => {
    const hosts = [makeHost('c1'), makeHost('g1', { group: 'fn_gpu' })];
    const groups = ['fn_gpu'];
    expect(zonesOf(hosts)).toBe(zonesOf(hosts));
    expect(zonesOf(hosts, groups)).toBe(zonesOf(hosts, groups));
    expect(zonesOf(hosts, groups)).not.toBe(zonesOf(hosts));
    expect(zonesOf([...hosts])).not.toBe(zonesOf(hosts));
  });
});
