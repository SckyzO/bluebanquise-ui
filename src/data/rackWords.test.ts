import { describe, expect, it } from 'vitest';
import { expand } from './nodeset';
import { rackOf, rackWords } from './rackWords';

const inRack = (set: string, rack: string | null) => expand(set).map((name) => ({ name, rack }));

describe('rackOf', () => {
  it('gives the rack of each host, read once for one list of hosts', () => {
    const hosts = [...inRack('c[001-002]', 'r01'), ...inRack('login1', null)];
    const racks = rackOf(hosts);
    expect([...racks]).toEqual([
      ['c001', 'r01'],
      ['c002', 'r01'],
      ['login1', null],
    ]);
    expect(rackOf(hosts)).toBe(racks);
    expect(rackOf([...hosts])).not.toBe(racks);
  });
});

describe('rackWords', () => {
  const racks = rackOf([
    ...inRack('c[129-160]', 'r05'),
    ...expand('n[001-058]').map((name, i) => ({ name, rack: `q${Math.min(i, 52)}` })),
    ...inRack('svc[1-2]', null),
  ]);

  it.each([
    ['24 nodes of one rack', expand('c[129-152]'), 'in rack r05'],
    ['58 nodes of 53 racks', expand('n[001-058]'), 'in 53 racks'],
    ['a node with no rack among them', ['c129', 'c130', 'svc1'], null],
    ['nodes with no rack', ['svc1', 'svc2'], null],
    ['a name the inventory does not have', ['c129', 'gone1'], null],
    ['no node', [], null],
  ])('%s', (_, names, words) => {
    expect(rackWords(names, racks)).toBe(words);
  });
});
