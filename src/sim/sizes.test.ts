import { describe, expect, it } from 'vitest';
import type { InventoryHost } from '../data/model';
import { siteOf } from './site';

const addresses = (h: InventoryHost) =>
  [h.ip, h.ibIp, h.bmcIp].filter((address) => address !== null);

describe.each(['medium'] as const)('the addresses of the %s cluster', (size) => {
  const all = siteOf(size).inventory.flatMap(addresses);

  it('gives none twice', () => {
    expect(new Set(all).size).toBe(all.length);
  });

  it('keeps each byte under 256', () => {
    const bytes = all.map((address) => address.split('.').map(Number));
    expect(bytes.filter((b) => b.length !== 4 || b.some((n) => !(n >= 0 && n < 256)))).toEqual([]);
  });
});

// A host used to be numbered by the digits of its name, which gave io01 the addresses of mds1.
it('moves the addresses of io[01-24] alone, two further each', () => {
  const { groups, byName } = siteOf('medium');
  const numbered = (name: string, net: number, plus: number) => {
    const num = Number(/\d+$/.exec(name)![0]) + plus;
    const end = `${net * 2 + Math.floor((num - 1) / 250)}.${((num - 1) % 250) + 1}`;
    return [`10.10.${end}`, `10.20.${end}`, `10.30.${end}`];
  };
  const moved: string[] = [];
  for (const { hosts, net } of groups) {
    for (const name of hosts) {
      const { ip, ibIp, bmcIp } = byName.get(name)!;
      const now = [ip, ibIp, bmcIp];
      const before = numbered(name, net, 0);
      if (now.every((address, i) => address === null || address === before[i])) continue;
      moved.push(name);
      expect(now, name).toEqual(numbered(name, net, 2));
    }
  }
  expect(moved).toEqual(
    Array.from({ length: 24 }, (_, i) => `io${String(i + 1).padStart(2, '0')}`)
  );
});
