import { describe, expect, it } from 'vitest';
import type { Alert, Host } from '../../data/model';
import { rackOf } from '../../data/rackWords';
import { groupLines, insideText } from './groupLines';

/** `n` hosts of a rack: "r202-01", "r202-02". */
const rack = (name: string | null, n: number): Host[] =>
  Array.from(
    { length: n },
    (_, i) =>
      ({ name: `${name ?? 'x'}-${String(i + 1).padStart(2, '0')}`, rack: name }) as unknown as Host
  );
const on = (host: string | null, labels: Record<string, string> = {}): Alert => ({
  fp: `NodeDown ${host}`,
  name: 'NodeDown',
  severity: 'critical',
  host,
  summary: '',
  since: 0,
  state: 'firing',
  labels,
});
const all = (hosts: Host[]) => hosts.map((h) => on(h.name));
/** The first host of `n` hosts, over `racks` racks of 32. */
const scattered = (n: number, racks: number) =>
  Array.from({ length: racks }, (_, i) => rack(`s${i + 1}`, 32)).flatMap((hosts, i) =>
    hosts.slice(0, i < n - racks ? 2 : 1)
  );
const everywhere = Array.from({ length: 60 }, (_, i) => rack(`s${i + 1}`, 32)).flat();

const text = (alerts: Alert[], hosts: Host[]) =>
  insideText(groupLines(alerts, hosts, 75), rackOf(hosts));

describe('groupLines', () => {
  it('has a whole rack apart, with its hosts in the order of the inventory', () => {
    const hosts = [...rack('r202', 32), ...rack('r203', 32)];
    const alerts = all(hosts.slice(0, 33)).reverse();
    const { racks, others } = groupLines(alerts, hosts, 75);
    expect(racks.map((r) => [r.rack, r.hosts.length, r.alerts.length])).toEqual([['r202', 32, 32]]);
    expect(racks[0]!.hosts.slice(0, 2)).toEqual(['r202-01', 'r202-02']);
    expect(others.map((a) => a.host)).toEqual(['r203-01']);
  });

  it('counts a rack past the percentage, and not at it', () => {
    const hosts = rack('r1', 32);
    expect(groupLines(all(hosts.slice(0, 24)), hosts, 75).racks).toEqual([]);
    expect(groupLines(all(hosts.slice(0, 25)), hosts, 75).racks).toHaveLength(1);
  });

  it('asks two hosts of a rack, whatever the percentage', () => {
    const hosts = rack('r1', 2);
    expect(groupLines(all(hosts.slice(0, 1)), hosts, 40).racks).toEqual([]);
    expect(groupLines(all(hosts), hosts, 40).racks).toHaveLength(1);
    expect(groupLines(all(rack('r2', 1)), rack('r2', 1), 40).racks).toEqual([]);
  });

  it('counts hosts, not alerts: one with two is one', () => {
    const hosts = rack('r1', 4);
    const alerts = [on('r1-01'), on('r1-01'), on('r1-02'), on('r1-02')];
    expect(groupLines(alerts, hosts, 75).racks).toEqual([]);
  });

  it('reads the rack of the host, not the label of the alert', () => {
    const hosts = [...rack('r1', 4), ...rack('r2', 4)];
    const alerts = rack('r1', 4).map((h) => on(h.name, { rack: 'r2' }));
    expect(groupLines(alerts, hosts, 75).racks.map((r) => r.rack)).toEqual(['r1']);
  });

  it('puts r9 before r10', () => {
    const hosts = [...rack('r10', 4), ...rack('r9', 4)];
    expect(groupLines(all(hosts), hosts, 75).racks.map((r) => r.rack)).toEqual(['r9', 'r10']);
  });
});

describe('insideText', () => {
  const r202 = rack('r202', 32);
  const five = ['r202', 'r203', 'r204', 'r205', 'r206'].flatMap((name) => rack(name, 32));

  it.each<[string, Alert[], Host[], string]>([
    [
      'a whole rack and others',
      all([...r202, ...scattered(59, 53)]),
      [...r202, ...everywhere],
      'whole rack r202 (32), and 59 other hosts in 53 racks',
    ],
    ['two whole racks', all(five.slice(0, 64)), five, 'whole racks r202 (32), r203 (32)'],
    ['five whole racks', all(five), five, 'whole racks r202 (32), r203 (32), r204 (32) and 2 more'],
    ['hosts of several racks', all(scattered(12, 11)), everywhere, '12 hosts in 11 racks'],
    ['hosts of one rack', all(r202.slice(0, 12)), r202, '12 hosts in rack r202'],
    ['hosts with no rack', all(rack(null, 12)), rack(null, 12), '12 hosts'],
    [
      'a whole rack and one host',
      all([...r202, everywhere[0]!]),
      [...r202, ...everywhere],
      'whole rack r202 (32), and 1 other host in rack s1',
    ],
    [
      'a whole rack and an alert about no host',
      [...all(r202), on(null)],
      r202,
      'whole rack r202 (32), and 1 alert about no host',
    ],
    [
      'the three',
      [...all([...r202, ...scattered(3, 3)]), on(null), on(null)],
      [...r202, ...everywhere],
      'whole rack r202 (32), 3 other hosts in 3 racks, and 2 alerts about no host',
    ],
    [
      'nothing about a host',
      Array.from({ length: 11 }, () => on(null)),
      r202,
      '11 alerts about no host',
    ],
  ])('says %s', (_, alerts, hosts, expected) => {
    expect(text(alerts, hosts)).toBe(expected);
  });
});
