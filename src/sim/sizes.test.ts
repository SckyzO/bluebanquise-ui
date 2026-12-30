import { beforeAll, describe, expect, it } from 'vitest';
import type { InventoryHost } from '../data/model';
import { expand } from '../data/nodeset';
import { rangeSeries } from './history';
import { createSimulatorSource } from './index';
import { clusterSeries } from './metrics';
import { serialize } from './serialize';
import { supervisionGroups } from './serialize/supervision';
import { RULES } from './rules';
import { siteOf, type ClusterSize } from './site';
import { slurmState } from './slurm';
import { STEPS } from './steps';
import { createWorld, DEFAULT_SEED, tick, type World } from './world';

// The only file that makes the large world, which takes seconds and the memory of 10,000 hosts.
const MAKE_TIMEOUT = 60_000;
const NOW = Date.UTC(2026, 11, 11, 9, 0, 0);
const HOUR = 3600e3;
// An hour of the large cluster is 3,600 ticks over 10,000 hosts.
const LARGE_HOUR_TIMEOUT = 180_000;

const addresses = (h: InventoryHost) =>
  [h.ip, h.ibIp, h.bmcIp].filter((address) => address !== null);

describe.each(['small', 'medium', 'large'] as const)('the addresses of the %s cluster', (size) => {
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

// Each world is made once, and only read; a test that ticks makes its own.
const made = new Map<ClusterSize, World>();
function worldOf(size: ClusterSize): World {
  const w = made.get(size) ?? createWorld(NOW, DEFAULT_SEED, size);
  made.set(size, w);
  return w;
}

const names = (hosts: World['hosts']) => hosts.map((h) => h.inv.name);
const nodes = (w: World) => w.hosts.filter((h) => h.slurm !== null);
const inState = (w: World, state: string) =>
  names(nodes(w).filter((h) => slurmState(h.slurm!) === state));
const alertsOf = (w: World, name: string) => w.alerts.filter((a) => a.host === name);

describe('the small cluster', () => {
  const w = worldOf('small');
  const host = (name: string) => w.byName.get(name)!;

  it('has 20 hosts in one rack and no island, 16 of them in Slurm', () => {
    expect(w.hosts).toHaveLength(20);
    expect(nodes(w)).toHaveLength(16);
    expect(new Set(w.hosts.map((h) => h.inv.rack))).toEqual(new Set(['r01']));
    expect(new Set(w.hosts.map((h) => h.inv.island))).toEqual(new Set([null]));
  });

  it('starts with a little of everything', () => {
    expect(host('c03').sup.latched).toBe(true);
    expect(host('c03').slurm!.reason).toBe('supervision: ssh_check_dmesg_errors');
    expect(host('c07').slurm!.reason).toBe('[mlefevre] IB link flapping, investigating');
    expect(inState(w, 'drain')).toEqual(['c03', 'c07', 'g02']);
    expect(names(w.hosts.filter((h) => h.sup.maintenance !== null))).toEqual(['g02']);
    expect(w.bbui.plans.map((p) => p.hosts)).toEqual([['c09', 'c10', 'c11', 'c12']]);
    expect(w.running.size).toBeGreaterThan(0);
    expect(alertsOf(w, 'io2').map((a) => a.name)).toEqual(['LustreOSTSpaceLow']);
  });

  it('gives the pages its own hosts, and no other', () => {
    const source = createSimulatorSource(createWorld(NOW, DEFAULT_SEED, 'small'));
    expect(
      source
        .getSnapshot()
        .hosts.map((h) => h.name)
        .sort()
    ).toEqual([...expand('c[01-12]'), ...expand('g[01-04]'), 'io1', 'io2', 'login1', 'mg1']);
    expect(source.hostDetail('c001')).toBeNull();
    expect(source.hostDetail('c01')).toMatchObject({ status: 'ready' });
  });

  it('always has a few jobs waiting, and never a queue that grows', () => {
    const busy = createWorld(NOW, DEFAULT_SEED, 'small');
    const waiting = [busy.pending.length];
    for (let i = 1; i <= 7200; i++) {
      tick(busy, NOW + i * 1000, STEPS);
      waiting.push(busy.pending.length);
    }
    expect(Math.min(...waiting)).toBeGreaterThan(0);
    expect(Math.max(...waiting)).toBeLessThanOrEqual(10);
  }, 30_000);

  it('names its own nodes in the lines of slurmctld', () => {
    const busy = createWorld(NOW, DEFAULT_SEED, 'small');
    for (let i = 1; i <= 600; i++) tick(busy, NOW + i * 1000, STEPS);
    const named = busy.logs.flatMap(({ text }) => /NodeList=(\S+)/.exec(text)?.[1] ?? []);
    expect(named.length).toBeGreaterThan(5);
    expect(named.filter((name) => !busy.byName.get(name)?.slurm)).toEqual([]);
  });

  it('has a partition of CPU nodes and one of GPU nodes, and mg1 in none', () => {
    const { partitionsOf } = w.site;
    const of = (name: string) => partitionsOf(name, host(name).group);
    expect([of('c01'), of('g01'), of('mg1')]).toEqual([['cpu'], ['gpu'], []]);
  });

  it('has the last two minutes of the journals', () => {
    const times = w.logs.map((l) => l.ts);
    expect(Math.min(...times)).toBeLessThan(NOW - 110_000);
    expect(Math.max(...times)).toBeGreaterThan(NOW - 10_000);
  });

  it('fires the alert of c03 a minute after its probe failed', () => {
    expect(alertsOf(w, 'c03').map((a) => [a.name, a.since])).toEqual([
      ['BlueBanquiseHostError', NOW - 3 * HOUR + 60_000],
    ]);
  });
});

describe('the large cluster', () => {
  let w: World;
  beforeAll(() => {
    w = worldOf('large');
  }, MAKE_TIMEOUT);
  const host = (name: string) => w.byName.get(name)!;

  it('has 10,000 hosts, 9,856 of them in Slurm', () => {
    expect(w.hosts).toHaveLength(10_000);
    expect(nodes(w)).toHaveLength(9_856);
  });

  it.each([
    ['c0033', 'r202', 'Iceberg 2'],
    ['c1280', 'r240', 'Iceberg 2'],
    ['c1313', 'r302', 'Iceberg 3'],
    ['c8960', 'r840', 'Iceberg 8'],
    ['mg1', 'r101', 'Iceberg 1'],
    ['mds1', 'r102', 'Iceberg 1'],
    ['io88', 'r104', 'Iceberg 1'],
    ['svc24', 'r105', 'Iceberg 1'],
    ['g640', 'g40', null],
    ['l256', 'l08', null],
    ['g001', 'g01', null],
    ['l001', 'l01', null],
  ])('puts %s in the rack %s, island %s', (name, rack, island) => {
    expect(host(name).inv).toMatchObject({ rack, rackGroup: `rack_${rack}`, island });
  });

  it('has racks of 32 hosts at most, 16 of GPU nodes, and none of Iceberg 1 in Slurm', () => {
    const racks = new Map<string, number>();
    for (const { inv } of w.hosts) racks.set(inv.rack!, (racks.get(inv.rack!) ?? 0) + 1);
    const sizes = [...racks].map(([rack, hosts]) => ({ rack, hosts }));
    expect(sizes.filter(({ rack, hosts }) => hosts > (rack.startsWith('g') ? 16 : 32))).toEqual([]);
    expect(racks.get('r101')).toBe(24);
    expect(racks.get('r105')).toBe(24);
    expect(nodes(w).filter((h) => h.inv.island === 'Iceberg 1')).toEqual([]);
  });

  it('has 91 nodes down, a whole rack of them, and 318 drained', () => {
    const down = inState(w, 'down');
    expect(down).toHaveLength(91);
    expect(inState(w, 'drain')).toHaveLength(318);
    const rack = names(w.hosts.filter((h) => h.inv.rack === 'r202'));
    expect(rack).toEqual(expand('c[0033-0064]'));
    expect(down.filter((name) => rack.includes(name))).toEqual(rack);
  });

  it('has two whole racks in maintenance and one never probed', () => {
    const cooling = names(w.hosts.filter((h) => ['r701', 'r702'].includes(h.inv.rack!)));
    expect(cooling).toEqual(expand('c[6401-6464]'));
    expect(cooling.filter((name) => host(name).sup.maintenance === null)).toEqual([]);
    const unprobed = names(w.hosts.filter((h) => !h.sup.probed));
    expect(unprobed).toEqual(['c0301', 'c0302', 'c0303', ...expand('c[8929-8960]')]);
  });

  it('plans the firmware of a rack that has nothing else', () => {
    const plan = w.bbui.plans.find((p) => p.reason === 'rack r302 firmware')!;
    expect(plan.hosts).toEqual(expand('c[1313-1344]'));
    expect(plan.hosts.filter((name) => slurmState(host(name).slurm!) === 'drain')).toEqual([]);
    expect(plan.hosts.filter((name) => alertsOf(w, name).length > 0)).toEqual([]);
  });

  it('dates the alerts of the hosts from what is wrong with them', () => {
    expect(w.alerts.filter((a) => a.derived && a.since > NOW - 30 * 60_000)).toEqual([]);
    // The rack lost its power 40 minutes ago: each alert waits as long as its rule says.
    const lost = NOW - 40 * 60_000;
    expect(alertsOf(w, 'c0033').map((a) => [a.name, a.since])).toEqual([
      ['NodeDown', lost + 15_000],
      ['BlueBanquiseHostError', lost + 60_000],
      ['NodeBMCUnreachable', lost + 5 * 60_000],
    ]);
  });

  it('lost nodes for want of power and for a slurmd that failed', () => {
    const lost = nodes(w).filter((h) => h.slurm!.down && h.inv.rack !== 'r202');
    expect(lost.filter((h) => h.power.state !== 'on').length).toBeGreaterThan(10);
    expect(
      lost.filter((h) => h.faults.ssh_check_services?.startsWith('slurmd inactive')).length
    ).toBeGreaterThan(10);
  });

  it('checks a large-memory node as a compute node, and spares both the memory alert', () => {
    expect(w.site.checks.get('fn_bigmem')).toEqual(w.site.checks.get('fn_compute'));
    const memory = RULES.find((r) => r.name === 'HostOutOfMemory')!.query;
    const batch = new RegExp(`^(?:${/job!~"([^"]+)"/.exec(memory)![1]})$`);
    const spared = w.site.groups.filter((g) => batch.test(`${g.id}_node_exporter`));
    expect(spared.map((g) => g.id)).toEqual(['fn_compute', 'fn_bigmem', 'fn_gpu']);
  });

  it('leaves no fault on a host whose power alone is gone', () => {
    const dark = w.hosts.filter((h) => h.power.state !== 'on');
    expect(dark.length).toBeGreaterThan(32 + 34);
    expect(dark.filter((h) => Object.keys(h.faults).length > 0)).toEqual([]);
  });

  it('has 31 partitions, the large-memory nodes in cpu too', () => {
    const { partitionsOf, groups } = w.site;
    const all = new Set(groups.flatMap((g) => g.hosts.flatMap((name) => partitionsOf(name, g))));
    expect(all.size).toBe(31);
    const { group } = host('l001');
    expect(partitionsOf('l001', group)).toEqual(['cpu', 'bigmem', 'viz', 'preempt']);
    // The first and the last project have 256 nodes, as the others.
    const compute = host('c0001').group;
    const having = (p: string) => compute.hosts.filter((n) => partitionsOf(n, compute).includes(p));
    expect(having('climate')).toEqual(expand('c[2561-2816]'));
    expect(having('energy')).toEqual(expand('c[5889-6144]'));
    expect(having('cpu_long')).toHaveLength(1280);
    const gpu = host('g001').group;
    expect(gpu.hosts.filter((n) => partitionsOf(n, gpu).includes('gpu_long'))).toHaveLength(128);
  });

  it('is four fifths busy, with 2,400 jobs waiting', () => {
    const sum = (of: 'alloc' | 'cpus') => nodes(w).reduce((n, h) => n + h.slurm![of], 0);
    const busy = sum('alloc') / sum('cpus');
    expect(busy).toBeGreaterThanOrEqual(0.78);
    expect(busy).toBeLessThanOrEqual(0.82);
    expect(w.pending).toHaveLength(2400);
  });

  it(
    'keeps its queue and its load for an hour',
    () => {
      const { backlog, pending } = w.site.load;
      expect(backlog.cpu + backlog.gpu).toBe(pending);
      // As the jobs are drawn: 70 % for the CPU nodes.
      expect(backlog.cpu / pending).toBeCloseTo(0.7);
      const later = createWorld(NOW, DEFAULT_SEED, 'large');
      for (let i = 1; i <= 3600; i++) tick(later, NOW + i * 1000, STEPS);
      expect(later.pending.length).toBeGreaterThan(2300);
      expect(later.pending.length).toBeLessThan(2500);
      const sum = (of: 'alloc' | 'cpus') => nodes(later).reduce((n, h) => n + h.slurm![of], 0);
      expect(sum('alloc') / sum('cpus')).toBeGreaterThanOrEqual(0.78);
    },
    LARGE_HOUR_TIMEOUT
  );
});

describe.each(['small', 'medium', 'large'] as const)('the past of the %s cluster', (size) => {
  let w: World;
  beforeAll(() => {
    w = worldOf(size);
  }, MAKE_TIMEOUT);

  it('has alerts, all over at the start', () => {
    const ended = w.endedAlerts.map((a) => a.endedAt);
    expect(ended.length).toBeGreaterThan(10);
    expect(ended).toEqual([...ended].sort((a, b) => a - b));
    for (const { since, endedAt } of w.endedAlerts) {
      expect(since).toBeGreaterThan(NOW - 24 * HOUR);
      expect(endedAt).toBeGreaterThan(since);
      expect(endedAt).toBeLessThan(w.runStart);
    }
  });

  describe.each([
    ['jobsRunning', 0.12],
    ['jobsPending', 0.45],
  ] as const)('%s', (metric, share) => {
    const atStart = () => (metric === 'jobsRunning' ? w.running.size : w.pending.length);

    it('goes up and down around the number of the start, over a day', () => {
      const now = atStart();
      const stepMs = 240_000;
      const day = rangeSeries(w, { metric, start: NOW - 24 * HOUR, end: NOW, stepMs });
      const values = day.map(([, v]) => v);
      expect(values).toHaveLength(360);
      expect(values.every((v) => Number.isInteger(v) && v >= 0)).toBe(true);
      const side = Math.max(...values.map((v) => Math.abs(v - now)));
      expect(side).toBeGreaterThan(0);
      expect(side).toBeLessThanOrEqual(Math.ceil(now * (share + 0.01)));
      // It is not cut at 1, as a share is.
      expect(Math.max(...values)).toBeGreaterThan(1);
      // Nor noise, nor a step where it meets the samples: two points in a row are close.
      const steps = values.slice(1).map((v, i) => Math.abs(v - values[i]!));
      expect(Math.max(...steps)).toBeLessThanOrEqual(Math.max(1, Math.ceil(now * share * 0.2)));
    });

    it('ends its samples with the number of the start', () => {
      const values = clusterSeries(w, metric).map(([, v]) => v);
      expect(values.at(-1)).toBe(atStart());
      // On a smaller cluster, so small a share of the jobs can be lost in the rounding.
      if (size === 'large') expect(new Set(values).size).toBeGreaterThan(1);
    });
  });
});

describe.each(['small', 'large'] as const)('the %s cluster', (size) => {
  beforeAll(() => {
    worldOf(size);
  }, MAKE_TIMEOUT);

  it('checks groups that have hosts, fn_bigmem on the large one alone', () => {
    const { groups } = supervisionGroups(worldOf(size));
    expect(groups.filter((g) => g.hosts.length === 0)).toEqual([]);
    expect(groups.some((g) => g.name === 'fn_bigmem')).toBe(size === 'large');
  });

  it('counts in SlurmNodesDrainedLong the nodes drained for more than a day', () => {
    const w = worldOf(size);
    const long = nodes(w).filter(({ slurm: s }) => s!.drain && s!.reasonAt! < NOW - 24 * HOUR);
    const alert = w.alerts.find((a) => a.name === 'SlurmNodesDrainedLong');
    const count = `${long.length} ${long.length === 1 ? 'node' : 'nodes'}`;
    expect(alert?.summary).toBe(`${count} drained for more than 24 h`);
  });

  it(
    'is the same again with the same seed, and runs a minute within its caps',
    () => {
      const again = createWorld(NOW, DEFAULT_SEED, size);
      const first = worldOf(size);
      expect(JSON.stringify(serialize(again, NOW)) === JSON.stringify(serialize(first, NOW))).toBe(
        true
      );
      for (let i = 1; i <= 60; i++) tick(again, NOW + i * 1000, STEPS);
      expect(again.logs.length).toBeLessThanOrEqual(again.caps.logs);
      expect(again.events.length).toBeLessThanOrEqual(again.caps.events);
      expect(again.journal.length).toBeLessThanOrEqual(again.caps.events);
      expect(again.actions.length).toBeLessThanOrEqual(again.caps.actions);
      expect(again.bbui.entries.length).toBeLessThanOrEqual(again.caps.store);
      expect(Math.max(...again.hosts.map((h) => h.console.length))).toBeLessThanOrEqual(
        again.caps.console
      );
    },
    MAKE_TIMEOUT
  );
});
