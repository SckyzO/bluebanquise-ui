import { describe, expect, it } from 'vitest';
import { fromFederator } from './federator';

describe('fromFederator', () => {
  it('reads the rack, the hardware and the OS of a host in its groups', () => {
    const groups = ['fn_compute', 'hw_supermicro_as2125', 'os_rocky9', 'rack_r01'];
    const [host] = fromFederator({ hosts: [{ host: 'c017', group: 'fn_compute', groups }] });
    // The federator gives no address and no GPU: `gpus` is absent, not empty.
    expect(host).toStrictEqual({
      name: 'c017',
      group: 'fn_compute',
      hw: 'hw_supermicro_as2125',
      os: 'os_rocky9',
      rack: 'r01',
      ip: null,
      ibIp: null,
      bmcIp: null,
    });
  });

  it('takes the first group of a kind', () => {
    const groups = ['rack_r02', 'os_b', 'hw_b', 'rack_r01', 'os_a', 'hw_a'];
    const [host] = fromFederator({ hosts: [{ host: 'c017', group: 'fn_compute', groups }] });
    expect(host).toMatchObject({ rack: 'r02', os: 'os_b', hw: 'hw_b' });
  });

  it('knows none of the three without groups, nor with groups of no such kind', () => {
    const hosts = fromFederator({
      hosts: [
        { host: 'c017', group: 'fn_compute' },
        { host: 'c018', group: 'none', groups: [] },
      ],
    });
    expect(hosts.map(({ hw, os, rack }) => [hw, os, rack])).toEqual([
      [null, null, null],
      [null, null, null],
    ]);
    expect(hosts.map((h) => h.group)).toEqual(['fn_compute', 'none']);
  });
});
