import { describe, expect, it } from 'vitest';
import type { Host } from '../../data/model';
import type { PackState } from '../../data/wire';
import { hostsInStates, parseStates, statesParam } from './hostRows';

const host = (name: string, fed: PackState): Host => ({
  name,
  group: 'fn_compute',
  rack: 'r1',
  hw: 'hw_x',
  os: 'os_y',
  packs: {},
  fed,
  hiddenError: false,
  latched: false,
  power: 'on',
  slurm: null,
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

describe('statesParam', () => {
  it('writes the states worst first, whatever the order they were picked in', () => {
    expect(statesParam(new Set<PackState>(['maintenance', 'error', 'unknown']))).toBe(
      'error,unknown,maintenance'
    );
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
