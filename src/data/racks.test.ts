import { describe, expect, it } from 'vitest';
import { DEFAULT_GROUP_PREFIXES, islandsOf, racksOf } from './racks';

/** The rack of each host, from its groups: its group and its name, or null. */
const racks = (hosts: string[][], prefixes: string[] = DEFAULT_GROUP_PREFIXES.rack) =>
  racksOf(hosts, prefixes).map((r) => r && [r.group, r.name]);
const rack = (groups: string[], prefixes?: string[]) => racks([groups], prefixes)[0];
const islands = (hosts: string[][], prefixes: string[] = DEFAULT_GROUP_PREFIXES.island) =>
  islandsOf(hosts, prefixes).map((i) => i && i.name);

describe('racksOf', () => {
  it.each([
    ['rack_r05', 'r05'],
    ['rack-12', '12'],
    ['rack1', '1'],
    ['rack_1', '1'],
  ])('reads %s as %s by default', (group, name) => {
    expect(rack(['fn_compute', group, 'os_rocky9'])).toEqual([group, name]);
  });

  it.each(['racks_storage', 'rackable', 'rack', 'rack_', 'rack-', 'my_rack_1', 'Rack_1'])(
    'does not take %s for a rack',
    (group) => {
      expect(rack([group])).toBeNull();
    }
  );

  it.each(['rack', 'rack_'])('reads rack_r05 as r05 when the prefix is %s', (prefix) => {
    expect(rack(['rack_r05'], [prefix])).toEqual(['rack_r05', 'r05']);
  });

  it('takes all that follows a prefix that ends with _ or -', () => {
    expect(rack(['rack_servers'], ['rack_'])).toEqual(['rack_servers', 'servers']);
    expect(rack(['row-a'], ['row-'])).toEqual(['row-a', 'a']);
    expect(rack(['rack1'], ['rack_'])).toBeNull();
    expect(rack(['rack_'], ['rack_'])).toBeNull();
  });

  it('reads r101 with r, and not rocky', () => {
    expect(rack(['rocky', 'r101'], ['r'])).toEqual(['r101', '101']);
    expect(rack(['rocky'], ['r'])).toBeNull();
  });

  it('puts a host in the first of its groups with _ after the prefix, else in the first', () => {
    expect(rack(['rack-servers', 'rack_r05'])).toEqual(['rack_r05', 'r05']);
    expect(rack(['rack1', 'rack-2', 'rack_r05', 'rack_r06'])).toEqual(['rack_r05', 'r05']);
    expect(rack(['rack-2', 'rack1'])).toEqual(['rack-2', '2']);
  });

  it('goes by the first prefix of the list that a group of the host has', () => {
    expect(rack(['rack_r05', 'bay1'], ['bay', 'rack'])).toEqual(['bay1', '1']);
    expect(rack(['rack_r05'], ['bay', 'rack'])).toEqual(['rack_r05', 'r05']);
  });

  it('reads no rack with an empty list, nor in no group', () => {
    expect(rack(['rack_r05'], [])).toBeNull();
    expect(rack([])).toBeNull();
  });

  it('shows two racks of one short name by their full names, and the others as before', () => {
    expect(racks([['rack1'], ['rack_1'], ['rack_1'], ['rack_2'], []])).toEqual([
      ['rack1', 'rack1'],
      ['rack_1', 'rack_1'],
      ['rack_1', 'rack_1'],
      ['rack_2', '2'],
      null,
    ]);
  });

  it('never shows two racks by one name, even when a full name is the short one of another', () => {
    expect(racks([['rack1'], ['rack_1'], ['rack_rack1']])).toEqual([
      ['rack1', 'rack1'],
      ['rack_1', 'rack_1'],
      ['rack_rack1', 'rack_rack1'],
    ]);
  });
});

describe('islandsOf', () => {
  it('keeps the word of the group', () => {
    expect(islands([['island_2'], ['iceberg2'], ['iceberg-3'], ['island_north']])).toEqual([
      'Island 2',
      'Iceberg 2',
      'Iceberg 3',
      'Island north',
    ]);
    expect(islands([['cell_4']], ['cell_'])).toEqual(['Cell 4']);
  });

  it('puts a host of an iceberg and of an island in the island, or as the list says', () => {
    expect(islands([['iceberg2', 'island3']])).toEqual(['Island 3']);
    expect(islands([['iceberg2', 'island3']], ['iceberg', 'island'])).toEqual(['Iceberg 2']);
  });

  it('shows island2 and island_2 by their full names', () => {
    expect(islands([['island2'], ['island_2'], ['iceberg2']])).toEqual([
      'island2',
      'island_2',
      'Iceberg 2',
    ]);
  });

  it('reads none with an empty list, nor in a word that starts the same', () => {
    expect(islands([['island2']], [])).toEqual([null]);
    expect(islands([['icebergs_all'], ['islander']])).toEqual([null, null]);
  });
});
