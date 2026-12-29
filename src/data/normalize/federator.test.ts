import { describe, expect, it } from 'vitest';
import { DEFAULT_GROUP_PREFIXES } from '../racks';
import { addressesOf, fromFederator } from './federator';

describe('fromFederator', () => {
  it('reads the rack, the island, the hardware and the OS of a host in its groups', () => {
    const groups = ['fn_compute', 'hw_supermicro_as2125', 'iceberg2', 'os_rocky9', 'rack_r01'];
    const [host] = fromFederator(
      { hosts: [{ host: 'c017', group: 'fn_compute', groups }] },
      DEFAULT_GROUP_PREFIXES
    );
    // The federator gives no address and no GPU: `gpus` is absent, not empty.
    expect(host).toStrictEqual({
      name: 'c017',
      group: 'fn_compute',
      hw: 'hw_supermicro_as2125',
      os: 'os_rocky9',
      rack: 'r01',
      rackGroup: 'rack_r01',
      island: 'Iceberg 2',
      ip: null,
      ibIp: null,
      bmcIp: null,
    });
  });

  it('takes the first group of a kind', () => {
    const groups = ['rack_r02', 'os_b', 'hw_b', 'rack_r01', 'os_a', 'hw_a'];
    const [host] = fromFederator(
      { hosts: [{ host: 'c017', group: 'fn_compute', groups }] },
      DEFAULT_GROUP_PREFIXES
    );
    expect(host).toMatchObject({ rack: 'r02', os: 'os_b', hw: 'hw_b' });
  });

  it('goes by the prefixes of the site', () => {
    const hosts = [{ host: 'c017', group: 'fn_compute', groups: ['bay_7', 'cell3', 'rack_r01'] }];
    const [host] = fromFederator({ hosts }, { rack: ['bay'], island: ['cell'] });
    expect(host).toMatchObject({ rack: '7', rackGroup: 'bay_7', island: 'Cell 3' });
    const [none] = fromFederator({ hosts }, { rack: [], island: [] });
    expect(none).toMatchObject({ rack: null, rackGroup: null, island: null });
  });

  it('tells rack1 and rack_1 apart, over the whole list', () => {
    const hosts = ['rack1', 'rack_1', 'rack_2'].map((rack, i) => ({
      host: `c${i}`,
      group: 'fn_compute',
      groups: [rack],
    }));
    const racks = fromFederator({ hosts }, DEFAULT_GROUP_PREFIXES).map((h) => h.rack);
    expect(racks).toEqual(['rack1', 'rack_1', '2']);
  });

  it('knows none of the four without groups, nor with groups of no such kind', () => {
    const hosts = fromFederator(
      {
        hosts: [
          { host: 'c017', group: 'fn_compute' },
          { host: 'c018', group: 'none', groups: [] },
        ],
      },
      DEFAULT_GROUP_PREFIXES
    );
    expect(hosts.map(({ hw, os, rack, island }) => [hw, os, rack, island])).toEqual([
      [null, null, null, null],
      [null, null, null, null],
    ]);
    expect(hosts.map((h) => h.group)).toEqual(['fn_compute', 'none']);
  });
});

describe('addressesOf', () => {
  const at = (name: string, ip4?: string | null) => ({ interface: name, ip4, network: 'net' });

  it('takes the first interface with an address, and the first of InfiniBand with one', () => {
    const [eno1, eno2] = [at('eno1', ''), at('eno2', '10.10.0.17')];
    const [ib0, ib1] = [at('ib0', ''), at('ib1', '10.20.0.17')];
    expect(addressesOf([eno1, eno2, ib0, ib1])).toMatchObject({
      ip: '10.10.0.17',
      ibIp: '10.20.0.17',
    });
  });

  it('gives none that the host does not have', () => {
    expect(addressesOf([at('eno1', '10.10.0.17')])).toMatchObject({
      ip: '10.10.0.17',
      ibIp: null,
    });
    for (const none of ['', null, undefined]) {
      expect(addressesOf([at('eno1', none)])).toEqual({
        ip: null,
        ibIp: null,
        interfaces: [{ name: 'eno1', ip: '' }],
      });
      const second = [at('eno1', none), at('eno2', '10.10.0.17')];
      expect(addressesOf(second).ip).toBe('10.10.0.17');
    }
    expect(addressesOf([])).toEqual({ ip: null, ibIp: null, interfaces: [] });
  });

  it('gives every interface under its own name, in the order of the inventory', () => {
    expect(addressesOf([at('eno2', '10.10.0.17'), at('ib1', '10.20.0.17')]).interfaces).toEqual([
      { name: 'eno2', ip: '10.10.0.17' },
      { name: 'ib1', ip: '10.20.0.17' },
    ]);
  });
});
