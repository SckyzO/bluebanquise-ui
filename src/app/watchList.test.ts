import { describe, expect, it } from 'vitest';
import type { Host } from '../data/model';
import type { PackState } from '../data/wire';
import { statesParam, watchList } from './watchList';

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

describe('watchList', () => {
  it('lists the hosts that are not OK, error first, then unknown, then maintenance, then by name', () => {
    const hosts = [
      host('c004', 'maintenance'),
      host('c003', 'ok'),
      host('c002', 'unknown'),
      host('c009', 'error'),
      host('c001', 'error'),
    ];
    expect(watchList(hosts).map((h) => h.name)).toEqual(['c001', 'c009', 'c002', 'c004']);
  });

  it('keeps 6 hosts at most, the worst ones', () => {
    const hosts = [
      ...Array.from({ length: 5 }, (_, i) => host(`m${i}`, 'maintenance')),
      ...Array.from({ length: 4 }, (_, i) => host(`e${i}`, 'error')),
    ];
    expect(watchList(hosts).map((h) => h.name)).toEqual(['e0', 'e1', 'e2', 'e3', 'm0', 'm1']);
  });

  it('does not reorder the snapshot', () => {
    const hosts = [host('b', 'maintenance'), host('a', 'error')];
    watchList(hosts);
    expect(hosts.map((h) => h.name)).toEqual(['b', 'a']);
  });
});

describe('statesParam', () => {
  it('writes the states worst first, whatever the order they were picked in', () => {
    expect(statesParam(new Set<PackState>(['maintenance', 'error', 'unknown']))).toBe(
      'error,unknown,maintenance'
    );
  });
});
