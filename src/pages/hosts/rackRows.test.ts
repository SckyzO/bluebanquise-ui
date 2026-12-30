import { describe, expect, it } from 'vitest';
import type { Host } from '../../data/model';
import type { PackState } from '../../data/wire';
import { createSimulatorSource } from '../../sim';
import { rackRows } from './rackRows';

const like = createSimulatorSource().getSnapshot().hosts[0]!;

const host = (
  name: string,
  rack: string | null,
  fed: PackState = 'ok',
  island: string | null = null
): Host => ({ ...like, name, rack, fed, island });

describe('rackRows', () => {
  it('counts the hosts of each rack by state', () => {
    expect(
      rackRows([
        host('c1', 'r01', 'error', 'Island 1'),
        host('c2', 'r01', 'maintenance', 'Island 1'),
        host('c3', 'r01', 'unknown', 'Island 1'),
        host('c4', 'r01', 'ok', 'Island 1'),
      ])
    ).toEqual([
      {
        rack: 'r01',
        island: 'Island 1',
        hosts: ['c1', 'c2', 'c3', 'c4'],
        counts: { error: 1, maintenance: 1, unknown: 1, ok: 1 },
        notOk: 3,
      },
    ]);
  });

  it('puts the largest share not OK first, then the names in natural order', () => {
    const rows = rackRows([
      // Two of four, then one of one: the share says which is the most touched, not the number.
      ...['a1', 'a2'].map((name) => host(name, 'r1', 'error')),
      ...['a3', 'a4'].map((name) => host(name, 'r1')),
      host('b1', 'r2', 'maintenance'),
      host('c1', 'r10'),
      host('d1', 'r9'),
    ]);
    expect(rows.map((r) => r.rack)).toEqual(['r2', 'r1', 'r9', 'r10']);
  });

  it('has one row for a rack of two islands, with the first island', () => {
    const rows = rackRows([
      host('c1', 'r01', 'ok', 'Island 10'),
      host('c2', 'r01', 'ok', 'Island 9'),
      host('c3', 'r01', 'ok', null),
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ island: 'Island 9', hosts: ['c1', 'c2', 'c3'] });
  });

  it('counts nothing, in natural order, while the states are not known', () => {
    const rows = rackRows([host('c1', 'r2', 'error'), host('c2', 'r1')], false);
    expect(rows.map((r) => [r.rack, r.counts, r.notOk])).toEqual([
      ['r1', {}, 0],
      ['r2', {}, 0],
    ]);
  });

  it('leaves out a host with no rack', () => {
    expect(rackRows([host('c1', null, 'error'), host('c2', 'r01')]).map((r) => r.hosts)).toEqual([
      ['c2'],
    ]);
  });
});
