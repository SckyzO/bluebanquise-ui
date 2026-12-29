import { describe, expect, it } from 'vitest';
import type { Host } from '../../data/model';
import type { PackState } from '../../data/wire';
import { hostsInStates, inInventory, parseNodesParam, parseStates } from './hostRows';

const host = (name: string, fed: PackState): Host => ({
  name,
  group: 'fn_compute',
  rack: 'r1',
  rackGroup: 'rack_r1',
  island: null,
  hw: 'hw_x',
  os: 'os_y',
  packs: {},
  fed,
  hiddenError: false,
  latched: false,
  failed: [],
  notChecked: [],
  noneChecked: false,
  neverProbed: false,
  power: 'on',
  slurm: null,
  draining: false,
  notResponding: false,
  slurmReason: '',
  slurmReasonAt: null,
  partitions: [],
});

describe('parseStates', () => {
  it('reads the states of the state parameter, and drops the words that are not one', () => {
    expect(parseStates('error,maintenance,nope')).toEqual(new Set(['error', 'maintenance']));
  });

  it('reads no parameter, or an empty one, as no state picked', () => {
    expect(parseStates(null)).toEqual(new Set());
    expect(parseStates('')).toEqual(new Set());
  });
});

describe('hostsInStates', () => {
  const hosts = [
    host('c004', 'maintenance'),
    host('c003', 'ok'),
    host('c002', 'unknown'),
    host('c009', 'error'),
    host('c001', 'error'),
  ];

  it('keeps the hosts in the picked states, worst first, then by name', () => {
    const picked = hostsInStates(hosts, new Set<PackState>(['maintenance', 'error']));
    expect(picked.map((h) => h.name)).toEqual(['c001', 'c009', 'c004']);
  });

  it('keeps every host when no state is picked', () => {
    expect(hostsInStates(hosts, new Set()).map((h) => h.name)).toEqual([
      'c001',
      'c009',
      'c002',
      'c004',
      'c003',
    ]);
  });
});

describe('parseNodesParam', () => {
  const known = new Set(['c001', 'c002', 'c003', 'c004']);

  it('reads a node set into its hosts', () => {
    expect(inInventory(parseNodesParam('c[001-003]'), known)).toEqual(['c001', 'c002', 'c003']);
  });

  it('keeps the hosts of a set that are still in the inventory, none when they all left', () => {
    expect(inInventory(parseNodesParam('c[003-005]'), known)).toEqual(['c003', 'c004']);
    expect(inInventory(parseNodesParam('c[005-009]'), known)).toEqual([]);
    expect(inInventory(null, known)).toBeNull();
  });

  it('reads a value over 2048 characters as no set, without expanding it', () => {
    const long = `c[${Array<string>(600).fill('1-4').join(',')}]`;
    expect(long.length).toBeGreaterThan(2048);
    expect(parseNodesParam(long)).toBeNull();
  });

  it('reads garbage, an empty value and no parameter as no set', () => {
    expect(parseNodesParam('c[001-')).toBeNull();
    expect(parseNodesParam('')).toBeNull();
    expect(parseNodesParam(null)).toBeNull();
  });
});

describe('hostsInStates with a node set', () => {
  const hosts = [host('c001', 'ok'), host('c002', 'error'), host('c003', 'ok')];

  it('keeps the hosts of the set, in the picked states', () => {
    expect(hostsInStates(hosts, new Set(), ['c001', 'c002']).map((h) => h.name)).toEqual([
      'c002',
      'c001',
    ]);
    expect(hostsInStates(hosts, new Set(['ok']), ['c001', 'c002']).map((h) => h.name)).toEqual([
      'c001',
    ]);
  });

  it('keeps the members of the group, in the picked states and in the node set', () => {
    const names = (...args: Parameters<typeof hostsInStates>) =>
      hostsInStates(...args).map((h) => h.name);
    const members = new Set(['c002', 'c003']);
    expect(names(hosts, new Set(), null, members)).toEqual(['c002', 'c003']);
    expect(names(hosts, new Set(['ok']), null, members)).toEqual(['c003']);
    expect(names(hosts, new Set(), ['c001', 'c002'], members)).toEqual(['c002']);
    expect(names(hosts, new Set(), null, new Set())).toEqual([]);
    expect(names(hosts, new Set(), null, null)).toHaveLength(3);
  });
});
