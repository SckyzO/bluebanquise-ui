import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CONFIG, DEFAULT_OPERATIONS, type OperationsConfig } from '../../config';
import { parseMatchers } from '../../data/matchers';
import type { Alert, Board, Host, HostDetail, Plan, Silence, Snapshot } from '../../data/model';
import { expand, fold } from '../../data/nodeset';
import { host as simHost } from '../../sim/world';
import { alertOf, endedKeys, hostlessFiring, itemOfHost, itemsOf, untimedKeys } from './issues';
import {
  HOUR,
  MINUTE,
  NOW,
  errorEvent,
  maintenanceDetail,
  makeAlert,
  makeBoard,
  makeHost,
  makeHosts,
  makeSnapshot,
  playScenario,
  seededOps,
} from './fixtures/ops';
import type { Item } from './types';

// The rack scenario runs the 488 hosts for minutes of simulated time: about 2 s on a workstation,
// more than twice that on a GitHub runner, past Vitest's 5 s.
const SCENARIO_TIMEOUT = 20_000;

const HOST_DOWN = DEFAULT_CONFIG.alerts.hostDown;

interface Case {
  hosts: Host[];
  alerts?: Alert[];
  silences?: Silence[];
  events?: Snapshot['events'];
  /** The nodes in maintenance, with their detail. */
  maintenance?: Record<string, { since: number; by: string; reason: string }>;
  board?: Board;
  config?: Partial<OperationsConfig>;
  /** The matchers of the alert that says a host is down, as config.json writes them. */
  hostDown?: string;
  sources?: Partial<Snapshot['sources']>;
  reads?: Snapshot['reads'];
}

// A snapshot by hand, and its items. A node in `maintenance` is in maintenance for Supervision.
function run(c: Case): { snapshot: Snapshot; items: Item[] } {
  const maint = c.maintenance ?? {};
  const hosts = c.hosts.map((h) =>
    maint[h.name] === undefined
      ? h
      : { ...h, packs: { ...h.packs, supervision: 'maintenance' as const } }
  );
  const base = makeSnapshot();
  const snapshot = makeSnapshot({
    hosts,
    alerts: c.alerts ?? [],
    silences: c.silences ?? [],
    events: c.events ?? [],
    sources: { ...base.sources, ...c.sources },
    board: c.board ?? makeBoard(),
    reads: c.reads ?? base.reads,
  });
  const details = new Map<string, HostDetail>(
    hosts
      .filter((h) => maint[h.name] !== undefined)
      .map((h) => [h.name, maintenanceDetail(h, maint[h.name])])
  );
  const config = { ...DEFAULT_OPERATIONS, ...c.config };
  const hostDown = c.hostDown === undefined ? HOST_DOWN : parseMatchers(c.hostDown)!;
  return { snapshot, items: itemsOf(snapshot, snapshot.board, details, config, hostDown) };
}

const itemsOfCase = (c: Case) => run(c).items;
// By first node: a node is in one item at most.
const byNode = (items: Item[]) =>
  [...items].sort((a, b) => (a.hosts[0] < b.hosts[0] ? -1 : a.hosts[0] > b.hosts[0] ? 1 : 0));
const nodeDown = (host: string, since = NOW - 10 * MINUTE) =>
  makeAlert({ name: 'NodeDown', severity: 'critical', host, since });
const highLoad = (host: string, since: number) =>
  makeAlert({ name: 'NodeHighLoad', severity: 'warning', host, since });
const silence = (over: Partial<Silence> & Pick<Silence, 'id' | 'endsAt'>): Silence => ({
  matchers: [],
  createdBy: 'akim',
  comment: 'chrony rework',
  startsAt: NOW - HOUR,
  state: 'active',
  ...over,
});
const equal = (name: string, value: string) => ({ name, value, isRegex: false, isEqual: true });

describe('signals', () => {
  // One host per source, each with a cause of its own.
  const sourcesCase = (): Case => ({
    hosts: [
      makeHost('m1', {
        slurm: 'drain',
        slurmReason: '[jdoe] DIMM swap',
        slurmReasonAt: NOW - HOUR,
      }),
      makeHost('d1', { power: 'off' }),
      makeHost('k1', {
        latched: true,
        failed: ['ssh_check_dmesg_errors'],
        packs: { supervision: 'error', operation: 'ok', slurm: 'ok' },
      }),
      makeHost('a1'),
      makeHost('i1'),
      makeHost('s1', {
        slurm: 'down',
        slurmReason: 'Not responding',
        slurmReasonAt: NOW - 40 * MINUTE,
      }),
      makeHost('s2', {
        slurm: 'drain',
        slurmReason: '[jdoe] IB link',
        slurmReasonAt: NOW - 50 * MINUTE,
      }),
    ],
    maintenance: { m1: { since: NOW - HOUR, by: 'jdoe', reason: 'DIMM swap' } },
    alerts: [
      nodeDown('d1', NOW - 10 * MINUTE),
      highLoad('a1', NOW - 30 * MINUTE),
      makeAlert({ name: 'NodeTempHigh', severity: 'info', host: 'i1', since: NOW - 35 * MINUTE }),
    ],
    events: [errorEvent('k1', NOW - 20 * MINUTE, ['ssh_check_dmesg_errors'])],
  });
  const summary = (items: Item[]) =>
    byNode(items).map((i) => [fold(i.hosts), i.kind, i.title, i.chip, i.rank, i.start]);

  it('each source gives its signal, and a stale pack gives none', () => {
    expect(summary(itemsOfCase(sourcesCase()))).toEqual([
      ['a1', 'issue', 'NodeHighLoad', 'Warning', 2, NOW - 30 * MINUTE],
      ['d1', 'issue', 'Node down', 'Critical', 0, NOW - 10 * MINUTE],
      ['i1', 'issue', 'NodeTempHigh', 'Info', 3, NOW - 35 * MINUTE],
      ['k1', 'issue', 'Kernel errors (dmesg)', 'Error', 1, NOW - 20 * MINUTE],
      ['m1', 'maintenance', 'DIMM swap', 'Maintenance', 4, NOW - HOUR],
      ['s1', 'issue', 'Slurm: down, Not responding', 'Down', 1, NOW - 40 * MINUTE],
      ['s2', 'issue', 'Slurm: drained, IB link', 'Drained', 3, NOW - 50 * MINUTE],
    ]);

    // Data older than three refresh periods: normalize says unknown for each host of the pack.
    const stale = sourcesCase();
    stale.hosts = stale.hosts.map((h) => ({
      ...h,
      packs: { ...h.packs, supervision: 'unknown', slurm: 'unknown' },
    }));
    stale.maintenance = {};
    expect(summary(itemsOfCase(stale)).map(([nodes]) => nodes)).toEqual(['a1', 'd1', 'i1']);

    // A pack that never answered: no summary, so no key on the hosts and a tile with no time.
    const silent = sourcesCase();
    silent.hosts = silent.hosts.map(({ packs: { slurm: _slurm, ...packs }, ...h }) => ({
      ...h,
      packs,
    }));
    silent.sources = { slurm: { ...makeSnapshot().sources.slurm, asOf: 0, refresh: 0 } };
    expect(summary(itemsOfCase(silent)).map(([nodes]) => nodes)).toEqual([
      'a1',
      'd1',
      'i1',
      'k1',
      'm1',
    ]);
  });

  it("an item carries its cause and each node's own signal: its time, and an alert's summary", () => {
    const hot = (host: string, since: number, summary: string) =>
      makeAlert({ name: 'HostHighTemperature', host, since, summary });
    const items = itemsOfCase(sourcesCase());
    const on = (host: string) => items.find((i) => i.hosts.includes(host))!;
    expect(byNode(items).map((i) => [fold(i.hosts), i.cause])).toEqual([
      ['a1', 'alert:NodeHighLoad'],
      ['d1', 'alert:NodeDown'],
      ['i1', 'alert:NodeTempHigh'],
      ['k1', 'check:ssh_check_dmesg_errors'],
      ['m1', 'maint:jdoe:DIMM swap'],
      ['s1', 'slurm:down:Not responding'],
      ['s2', 'slurm:drain:IB link'],
    ]);
    expect(on('k1').signals.get('k1')).toMatchObject({
      host: 'k1',
      cause: 'check:ssh_check_dmesg_errors',
      label: 'Kernel errors (dmesg)',
      at: NOW - 20 * MINUTE,
      summary: null,
    });
    expect(on('s2').signals.get('s2')).toMatchObject({
      label: 'Slurm: drained, IB link',
      publicLabel: 'Slurm: drained',
      at: NOW - 50 * MINUTE,
      summary: null,
    });

    // Several nodes: each with its own time and summary, in inventory order.
    const temps = itemsOfCase({
      hosts: makeHosts('c[301-303]'),
      alerts: [
        hot('c303', NOW - 9 * MINUTE, 'CPU temperature 95 °C'),
        hot('c301', NOW - 12 * MINUTE, 'CPU temperature 92 °C'),
      ],
    });
    expect(temps.map((i) => [i.cause, i.hosts])).toEqual([
      ['alert:HostHighTemperature', ['c301', 'c303']],
    ]);
    expect([...temps[0].signals.values()].map((s) => [s.host, s.at, s.summary])).toEqual([
      ['c301', NOW - 12 * MINUTE, 'CPU temperature 92 °C'],
      ['c303', NOW - 9 * MINUTE, 'CPU temperature 95 °C'],
    ]);
  });

  it("alertOf reads the alert's name back from its cause, and null from any other cause", () => {
    const items = itemsOfCase(sourcesCase());
    expect(byNode(items).map((i) => alertOf(i.cause))).toEqual([
      'NodeHighLoad',
      'NodeDown',
      'NodeTempHigh',
      null,
      null,
      null,
      null,
    ]);
  });

  it('a host whose Supervision state is unknown gives no check and no maintenance signal', () => {
    const never = makeHost('c301', {
      latched: true,
      failed: ['ssh_check_dmesg_errors'],
      packs: { supervision: 'unknown', operation: 'ok', slurm: 'ok' },
    });
    const items = run({
      hosts: [never],
      events: [errorEvent('c301', NOW - HOUR, ['ssh_check_dmesg_errors'])],
    }).items;
    expect(items).toEqual([]);
    // Its detail still says maintenance: Supervision does not, so it is not.
    const snapshot = makeSnapshot({ hosts: [never] });
    const details = new Map([
      ['c301', maintenanceDetail(never, { since: NOW - HOUR, by: 'jdoe', reason: 'RAM' })],
    ]);
    expect(itemsOf(snapshot, snapshot.board, details, DEFAULT_OPERATIONS, HOST_DOWN)).toEqual([]);
    // The other packs still count.
    const drained = {
      ...never,
      slurm: 'drain' as const,
      slurmReason: '[jdoe] RAM',
      slurmReasonAt: NOW,
    };
    expect(itemsOfCase({ hosts: [drained] }).map((i) => i.title)).toEqual(['Slurm: drained, RAM']);
  });

  it('one cause per node, in the order maintenance, NodeDown, check, other alert, Slurm down, Slurm drained', () => {
    const everything = (): Case => ({
      hosts: [
        makeHost('c001', {
          latched: true,
          failed: ['ssh_check_dmesg_errors'],
          slurm: 'down',
          slurmReason: 'Not responding',
          slurmReasonAt: NOW - 5 * MINUTE,
        }),
      ],
      maintenance: { c001: { since: NOW - HOUR, by: 'jdoe', reason: 'DIMM swap' } },
      alerts: [nodeDown('c001'), highLoad('c001', NOW - 20 * MINUTE)],
      events: [errorEvent('c001', NOW - 30 * MINUTE, ['ssh_check_dmesg_errors'])],
    });
    const causes: string[] = [];
    const c = everything();
    const step = (change: (c: Case) => void) => {
      change(c);
      const items = itemsOfCase(c);
      expect(items).toHaveLength(1);
      // The title says which signal names the node.
      causes.push(items[0].title);
    };
    step(() => {});
    step((c) => (c.maintenance = {}));
    step((c) => (c.alerts = c.alerts!.filter((a) => a.name !== 'NodeDown')));
    step((c) => (c.hosts = [{ ...c.hosts[0], latched: false, failed: [] }]));
    step((c) => (c.alerts = []));
    step((c) => (c.hosts = [{ ...c.hosts[0], slurm: 'drain', slurmReason: '[jdoe] IB' }]));
    expect(causes).toEqual([
      'DIMM swap',
      'Node down',
      'Kernel errors (dmesg)',
      'NodeHighLoad',
      'Slurm: down, Not responding',
      'Slurm: drained, IB',
    ]);

    // The others are listed with the item, in the same order.
    expect(itemsOfCase(everything())[0].also).toEqual([
      { label: 'Node down', count: 1 },
      { label: 'Kernel errors', count: 1 },
      { label: 'NodeHighLoad', count: 1 },
      { label: 'Slurm down', count: 1 },
    ]);
  });

  describe('the alert that says a host is down, by its matchers', () => {
    const TWO_NAMES = 'alertname=~"HostInstanceDown|DemoHostDown"';
    const BY_JOB = 'alertname="TargetDown", job=~".+_node"';
    const latched = (name: string) =>
      makeHost(name, { latched: true, failed: ['ssh_check_dmesg_errors'] });
    const target = (host: string, job: string, over: Partial<Alert> = {}) =>
      makeAlert({
        name: 'TargetDown',
        host,
        fp: `TargetDown|${host}|${job}`,
        labels: { alertname: 'TargetDown', host, job },
        ...over,
      });
    const named = (items: Item[]) => items.map((i) => [i.title, i.hosts, i.also]);

    it('a firing HostInstanceDown leads as NodeDown does by default, and names a rack', () => {
      const down = (host: string) =>
        makeAlert({ name: 'HostInstanceDown', severity: 'critical', host });
      const [item, ...rest] = itemsOfCase({
        hosts: [latched('c001')],
        alerts: [down('c001'), highLoad('c001', NOW)],
        hostDown: TWO_NAMES,
      });
      expect(rest).toEqual([]);
      expect([item.title, item.cause, item.chip]).toEqual([
        'Node down',
        'alert:HostInstanceDown',
        'Critical',
      ]);
      expect(item.signals.get('c001')!.hostDown).toBe(true);
      expect(item.also).toEqual([
        { label: 'Kernel errors', count: 1 },
        { label: 'NodeHighLoad', count: 1 },
      ]);
      const rack = makeHosts('c[001-004]', { rack: 'r07' });
      const racked = { hosts: rack, alerts: rack.map((h) => down(h.name)) };
      expect(itemsOfCase({ ...racked, hostDown: TWO_NAMES }).map((i) => i.title)).toEqual([
        'Rack r07 is down',
      ]);
      // With the default, it is an alert among others.
      expect(itemsOfCase(racked).map((i) => i.title)).toEqual(['HostInstanceDown in rack r07']);
    });

    it('NodeDown is an alert among others once the matchers name another', () => {
      const items = itemsOfCase({
        hosts: [latched('c001')],
        alerts: [nodeDown('c001')],
        hostDown: TWO_NAMES,
      });
      expect(named(items)).toEqual([
        ['Kernel errors (dmesg)', ['c001'], [{ label: 'NodeDown', count: 1 }]],
      ]);
    });

    it('in "Also on these nodes", it comes before the check, whatever its name', () => {
      const [item] = itemsOfCase({
        hosts: [latched('c001')],
        alerts: [
          makeAlert({ name: 'DemoHostDown', host: 'c001' }),
          makeAlert({ name: 'AHighLoad', host: 'c001' }),
        ],
        maintenance: { c001: { since: NOW - HOUR, by: 'jdoe', reason: 'DIMM swap' } },
        hostDown: TWO_NAMES,
      });
      expect(item.also.map((a) => a.label)).toEqual(['Node down', 'Kernel errors', 'AHighLoad']);
    });

    it('several on a node are one signal, whatever their names: the most severe', () => {
      const items = itemsOfCase({
        hosts: [makeHost('c001')],
        alerts: [
          makeAlert({ name: 'DemoHostDown', host: 'c001', since: NOW - HOUR }),
          makeAlert({ name: 'DemoHostDown', host: 'c001', since: NOW - MINUTE }),
          makeAlert({ name: 'HostInstanceDown', severity: 'critical', host: 'c001' }),
          makeAlert({ name: 'HostInstanceDown', host: 'c001', since: NOW - HOUR }),
        ],
        hostDown: TWO_NAMES,
      });
      expect(named(items)).toEqual([['Node down', ['c001'], []]]);
      expect(items[0].cause).toBe('alert:HostInstanceDown');
    });

    it('one that fires leads one that is silenced: the node is not silenced', () => {
      const [item] = itemsOfCase({
        hosts: [makeHost('c001')],
        alerts: [
          makeAlert({
            name: 'HostInstanceDown',
            severity: 'critical',
            host: 'c001',
            state: 'silenced',
            silencedBy: ['s1'],
          }),
          makeAlert({ name: 'DemoHostDown', host: 'c001' }),
        ],
        silences: [silence({ id: 's1', endsAt: NOW + HOUR })],
        hostDown: TWO_NAMES,
      });
      expect([item.title, item.cause, item.silencedUntil, item.also]).toEqual([
        'Node down',
        'alert:DemoHostDown',
        null,
        [],
      ]);
    });

    it('nodes down under two names are one row, by the alert of its first node', () => {
      const items = itemsOfCase({
        hosts: makeHosts('c[001-002]'),
        alerts: [
          makeAlert({ name: 'DemoHostDown', host: 'c001', since: NOW - MINUTE }),
          makeAlert({ name: 'HostInstanceDown', host: 'c002', since: NOW - 2 * MINUTE }),
        ],
        hostDown: TWO_NAMES,
      });
      expect(named(items)).toEqual([['Node down', ['c001', 'c002'], []]]);
      expect(items[0].cause).toBe('alert:HostInstanceDown');
    });

    it('a more severe alert of the same name and another job does not hide it', () => {
      const items = itemsOfCase({
        hosts: [makeHost('c001')],
        alerts: [
          target('c001', 'ipmi', { severity: 'critical' }),
          target('c001', 'hpc_node', { summary: 'c001 does not answer' }),
        ],
        hostDown: BY_JOB,
      });
      expect(named(items)).toEqual([['Node down', ['c001'], [{ label: 'TargetDown', count: 1 }]]]);
      expect(items[0].signals.get('c001')!.summary).toBe('c001 does not answer');
    });

    it('a node that is down is never grouped with one that has the same alert for another job', () => {
      const items = itemsOfCase({
        hosts: makeHosts('c[001-002]'),
        alerts: [target('c001', 'hpc_node'), target('c002', 'ipmi')],
        hostDown: BY_JOB,
      });
      expect(named(items)).toEqual([
        ['Node down', ['c001'], []],
        ['TargetDown', ['c002'], []],
      ]);
    });
  });

  it('among the other alerts, the most severe first, then the oldest, then by name', () => {
    const alerts = [
      makeAlert({ name: 'B', severity: 'warning', host: 'c001', since: NOW - 10 * MINUTE }),
      makeAlert({ name: 'A', severity: 'warning', host: 'c001', since: NOW - 10 * MINUTE }),
      makeAlert({ name: 'D', severity: 'warning', host: 'c001', since: NOW - 30 * MINUTE }),
      makeAlert({ name: 'C', severity: 'critical', host: 'c001', since: NOW - MINUTE }),
    ];
    const causeWith = (names: string[]) =>
      itemsOfCase({
        hosts: [makeHost('c001')],
        alerts: alerts.filter((a) => names.includes(a.name)),
      })[0].title;
    expect(causeWith(['A', 'B', 'C', 'D'])).toBe('C');
    expect(causeWith(['A', 'B', 'D'])).toBe('D');
    expect(causeWith(['A', 'B'])).toBe('A');
  });

  it('the first failed check names it; a latched error that passes now takes the check of its newest Error event, else check:latched', () => {
    const items = itemsOfCase({
      hosts: [
        makeHost('c001', { latched: true, failed: ['ssh', 'ssh_check_dmesg_errors', 'drift'] }),
        makeHost('c002', { latched: true }),
        makeHost('c003', { latched: true }),
        makeHost('c004', { latched: true }),
      ],
      events: [
        errorEvent('c001', NOW - HOUR, ['ssh', 'ssh_check_dmesg_errors', 'drift']),
        errorEvent('c002', NOW - 2 * HOUR, ['ssh_check_mce_errors']),
        errorEvent('c002', NOW - HOUR, ['check_bmc', 'ssh_check_dmesg_errors']),
        errorEvent('c003', NOW - HOUR, ['ssh_check_disk_smart']),
      ],
    });
    expect(byNode(items).map((i) => [fold(i.hosts), i.title, i.start])).toEqual([
      ['c001', 'SSH reachable (ssh)', NOW - HOUR],
      ['c002', 'BMC answers (bmc)', NOW - HOUR],
      ['c003', 'Disk health (SMART) (disk_smart)', NOW - HOUR],
      // Its event left the feed: no time of its own, and none seen yet.
      ['c004', 'Latched error', NOW],
    ]);
  });

  it('a check is timed by the newest Error event when it names it; else it takes its first-seen time', () => {
    // Latched 41 min ago on services; bmc fails since, with no Error event of its own (the error
    // was latched already).
    const c145 = makeHost('c145', { latched: true, failed: ['check_bmc', 'ssh_check_services'] });
    const events = [
      errorEvent('c145', NOW - 41 * MINUTE, ['ssh_check_services']),
      errorEvent('c145', NOW - 3 * HOUR, ['ssh_check_dmesg_errors']),
    ];
    // The time of the check that gives the title, then the age: services still fails.
    const timesOf = (c: Case) => itemsOfCase(c).map((i) => [i.signals.get('c145')!.at, i.start]);
    const { snapshot, items } = run({ hosts: [c145], events });
    expect(untimedKeys(snapshot)).toEqual(['c145|check:check_bmc']);
    expect(items.map((i) => i.title)).toEqual(['BMC answers (bmc)']);
    expect(timesOf({ hosts: [c145], events })).toEqual([[NOW, NOW - 41 * MINUTE]]);
    const seen = makeBoard({ firstSeen: { 'c145|check:check_bmc': NOW - 2 * MINUTE } });
    expect(timesOf({ hosts: [c145], events, board: seen })).toEqual([
      [NOW - 2 * MINUTE, NOW - 41 * MINUTE],
    ]);
    // An older event that names it is of a failure settled since: it does not time it.
    const named = [
      ...events,
      errorEvent('c145', NOW - 5 * HOUR, ['check_bmc', 'ssh_check_dmesg_errors']),
    ];
    expect(timesOf({ hosts: [c145], events: named })).toEqual([[NOW, NOW - 41 * MINUTE]]);
  });

  it('one reason is one cause, whoever wrote it and however Supervision signs it', () => {
    const drained = (name: string, reason: string) =>
      makeHost(name, { slurm: 'drain', slurmReason: reason, slurmReasonAt: NOW - MINUTE });
    const items = itemsOfCase({
      hosts: [
        drained('c001', '[supervision] ssh_check_dmesg_errors'),
        drained('c002', '[jdoe] ssh_check_dmesg_errors'),
        drained('c003', 'ssh_check_dmesg_errors'),
        drained('c004', 'supervision: ssh_check_dmesg_errors'),
      ],
    });
    expect(items.map((i) => [i.title, i.hosts])).toEqual([
      ['Slurm: drained, ssh_check_dmesg_errors', ['c001', 'c002', 'c003', 'c004']],
    ]);
  });

  it('a silenced alert makes a signal marked silenced; an inhibited one never names its node; a pending one and a host-less one make none', () => {
    const { snapshot, items } = run({
      hosts: [makeHost('svc4'), makeHost('c001'), makeHost('c002'), makeHost('c003')],
      alerts: [
        // Alertmanager names the silences that hold it; one of them is not in the list any more.
        makeAlert({
          name: 'NodeClockSkew',
          host: 'svc4',
          since: NOW - 3 * HOUR,
          state: 'silenced',
          silencedBy: ['s-4h', 's-6h', 's-gone'],
        }),
        // Only an inhibited alert: nothing names c001.
        makeAlert({
          name: 'BlueBanquiseHostError',
          severity: 'critical',
          host: 'c001',
          state: 'inhibited',
        }),
        // NodeDown names c002; what it inhibits is not listed with it either.
        nodeDown('c002'),
        makeAlert({ name: 'NodeBMCUnreachable', host: 'c002', state: 'inhibited' }),
        makeAlert({ name: 'NodeMemoryPressure', host: 'c003', state: 'pending' }),
        makeAlert({ name: 'SlurmNodesDrainedLong', severity: 'info', state: 'firing' }),
        makeAlert({ name: 'Watchdog', severity: 'info', state: 'silenced' }),
        makeAlert({ name: 'NodesFlapping', state: 'pending' }),
      ],
      silences: [
        silence({ id: 's-4h', endsAt: NOW + 4 * HOUR }),
        silence({ id: 's-6h', endsAt: NOW + 6 * HOUR }),
        // Its labels match, but Alertmanager does not name it for the alert.
        silence({ id: 's-9h', matchers: [equal('host', 'svc4')], endsAt: NOW + 9 * HOUR }),
      ],
    });
    expect(byNode(items).map((i) => [fold(i.hosts), i.title, i.silencedUntil, i.also])).toEqual([
      ['c002', 'Node down', null, []],
      ['svc4', 'NodeClockSkew', NOW + 6 * HOUR, []],
    ]);
    // Only the firing one: a silenced or pending alert is not "firing".
    expect(hostlessFiring(snapshot)).toBe(1);
  });

  it('an item is silenced while every node of it is, until the first of their silences ends', () => {
    const skew = (host: string, silencedBy: string[], state: Alert['state'] = 'silenced') =>
      makeAlert({ name: 'NodeClockSkew', host, since: NOW - HOUR, state, silencedBy });
    const silences = [
      silence({ id: 's-1h', endsAt: NOW + HOUR }),
      silence({ id: 's-3h', endsAt: NOW + 3 * HOUR }),
    ];
    const hosts = makeHosts('svc[1-3]');
    const silenced = (alerts: Alert[]) =>
      itemsOfCase({ hosts, alerts, silences }).map((i) => [i.hosts, i.silencedUntil]);
    // svc1 until its last silence ends, 3 h; svc2 until 1 h: the item until 1 h.
    expect(silenced([skew('svc1', ['s-1h', 's-3h']), skew('svc2', ['s-1h'])])).toEqual([
      [['svc1', 'svc2'], NOW + HOUR],
    ]);
    expect(
      silenced([skew('svc1', ['s-3h']), skew('svc2', ['s-1h']), skew('svc3', [], 'firing')])
    ).toEqual([[['svc1', 'svc2', 'svc3'], null]]);
    // Muted by a time interval: silenced, by no silence, so with no end to say.
    expect(silenced([skew('svc1', [])])).toEqual([[['svc1'], null]]);
  });
});

describe('the age of a node', () => {
  const drained = (name: string, at: number | null) =>
    makeHost(name, { slurm: 'drain', slurmReason: '[jdoe] IB link', slurmReasonAt: at });
  const ages = (c: Case) =>
    byNode(itemsOfCase(c)).map((i) => [i.title, i.start, i.startIsFallback]);

  it('is that of its oldest signal, whichever gives the title', () => {
    const hosts = [drained('c098', NOW - 26 * HOUR)];
    expect(ages({ hosts })).toEqual([['Slurm: drained, IB link', NOW - 26 * HOUR, false]]);
    // The alert about that drain fires: it gives the title, and the age goes on.
    const alerts = [makeAlert({ name: 'SlurmNodeWarning', host: 'c098', since: NOW - MINUTE })];
    expect(ages({ hosts, alerts })).toEqual([['SlurmNodeWarning', NOW - 26 * HOUR, false]]);
    // A signal that comes after the one of the title does not make it younger.
    expect(ages({ hosts: [drained('c098', NOW)], alerts })).toEqual([
      ['SlurmNodeWarning', NOW - MINUTE, false],
    ]);
  });

  it('comes from the signals that have a time, and is unknown when none has', () => {
    const failing = { latched: true, failed: ['ssh_check_dmesg_errors'] };
    const age = (at: number | null, board = makeBoard()) =>
      ages({ hosts: [{ ...drained('c001', at), ...failing }], board });
    expect(age(NOW - HOUR)).toEqual([['Kernel errors (dmesg)', NOW - HOUR, false]]);
    // A first-seen time is one, on a signal that does not give the title too.
    const board = makeBoard({ firstSeen: { 'c001|slurm:drain:IB link': NOW - 2 * HOUR } });
    expect(age(null, board)).toEqual([['Kernel errors (dmesg)', NOW - 2 * HOUR, false]]);
    expect(age(null)).toEqual([['Kernel errors (dmesg)', NOW, true]]);
  });

  it('goes on when a second check fails and gives the title, while the first still fails', () => {
    const events = [errorEvent('c017', NOW - 3 * HOUR, ['ssh_check_services'])];
    const failing = (...failed: string[]) => [makeHost('c017', { latched: true, failed })];
    expect(ages({ hosts: failing('check_bmc', 'ssh_check_services'), events })).toEqual([
      ['BMC answers (bmc)', NOW - 3 * HOUR, false],
    ]);
    // The first one passes again: nothing says when this one failed.
    expect(ages({ hosts: failing('check_bmc'), events })).toEqual([
      ['BMC answers (bmc)', NOW, true],
    ]);
  });

  describe('from the events read of the hosts in error', () => {
    const names = expand('c[001-032]');
    const fell = NOW - 3 * HOUR;
    const failing = (name: string, over: Partial<Host> = {}) =>
      makeHost(name, {
        rack: 'r05',
        latched: true,
        failed: ['ssh'],
        packs: { supervision: 'error', operation: 'ok', slurm: 'ok' },
        ...over,
      });
    /** The items once the events of `read` have come, by host: when each failed on ssh. */
    const itemsWith = (hosts: Host[], read: Record<string, number>, board = makeBoard()) => {
      const snapshot = makeSnapshot({ hosts, board });
      const details = new Map<string, HostDetail>(
        hosts
          .filter((h) => read[h.name] !== undefined)
          .map((h) => [
            h.name,
            {
              ...maintenanceDetail(h, { since: null, by: '', reason: '' }),
              supervision: null,
              events: [errorEvent(h.name, read[h.name]!, ['ssh'])],
            },
          ])
      );
      return itemsOf(snapshot, board, details, DEFAULT_OPERATIONS, HOST_DOWN);
    };
    const said = (items: Item[]) =>
      items.map((i) => [i.title, i.hosts.length, i.start, i.startIsFallback]);

    it('a rack read by half stays one item, named by its rack', () => {
      const hosts = names.map((name) => failing(name));
      const read = (count: number) =>
        Object.fromEntries(names.slice(0, count).map((name) => [name, fell]));
      const title = 'SSH reachable (ssh) in rack r05';
      expect(said(itemsWith(hosts, read(0)))).toEqual([[title, 32, NOW, true]]);
      expect(said(itemsWith(hosts, read(20)))).toEqual([[title, 32, fell, false]]);
      expect(said(itemsWith(hosts, read(32)))).toEqual([[title, 32, fell, false]]);
    });

    it('nodes that failed far apart stay one item, as old as the last', () => {
      const hosts = ['c001', 'c002'].map((name) => failing(name, { rack: null }));
      const read = { c001: NOW - 72 * HOUR, c002: NOW - 2 * MINUTE };
      expect(said(itemsWith(hosts, read))).toEqual([
        ['SSH reachable (ssh)', 2, NOW - 2 * MINUTE, false],
      ]);
    });

    it('a latched error keeps its title, and takes the time of its event', () => {
      const hosts = [failing('c001', { rack: null, failed: [] })];
      expect(said(itemsWith(hosts, { c001: fell }))).toEqual([['Latched error', 1, fell, false]]);
    });

    it('go before the first-seen time of the same check, which may be of an older failure', () => {
      const hosts = [failing('c001', { rack: null })];
      const board = makeBoard({ firstSeen: { 'c001|check:ssh': NOW - 20 * HOUR } });
      expect(said(itemsWith(hosts, { c001: fell }, board))).toEqual([
        ['SSH reachable (ssh)', 1, fell, false],
      ]);
    });
  });

  it('is never that of an earlier failure, settled since', () => {
    const DAY = 24 * HOUR;
    const events = [
      errorEvent('c017', NOW - 5 * DAY, ['ssh_check_services']),
      errorEvent('c017', NOW - HOUR, ['check_bmc']),
    ];
    const failing = (...failed: string[]) => [makeHost('c017', { latched: true, failed })];
    // services fails again after bmc latched the error: no event says when.
    expect(ages({ hosts: failing('check_bmc', 'ssh_check_services'), events })).toEqual([
      ['BMC answers (bmc)', NOW - HOUR, false],
    ]);
    // The other way round: the check of the title is the one that failed 5 days ago.
    const swapped = [
      errorEvent('c017', NOW - 5 * DAY, ['check_bmc']),
      errorEvent('c017', NOW - HOUR, ['ssh_check_services']),
    ];
    expect(ages({ hosts: failing('check_bmc', 'ssh_check_services'), events: swapped })).toEqual([
      ['BMC answers (bmc)', NOW - HOUR, false],
    ]);
  });

  it('waits for its first-seen time when only a settled failure names its check', () => {
    const { snapshot, items } = run({
      hosts: [makeHost('c017', { latched: true, failed: ['check_bmc'] })],
      events: [
        errorEvent('c017', NOW - 120 * HOUR, ['check_bmc']),
        errorEvent('c017', NOW - HOUR, ['ssh']),
      ],
    });
    expect(items).toMatchObject([{ start: NOW, startIsFallback: true }]);
    expect(untimedKeys(snapshot)).toEqual(['c017|check:check_bmc']);
  });

  it('of one in maintenance is that of the maintenance', () => {
    const hosts = [drained('c001', NOW - 26 * HOUR)];
    const maintenance = { c001: { since: NOW - HOUR, by: 'jdoe', reason: 'DIMM swap' } };
    expect(ages({ hosts, maintenance })).toEqual([['DIMM swap', NOW - HOUR, false]]);
  });

  it('makes its group older only when every node of the group is', () => {
    const names = expand('c[001-032]');
    const day = NOW - 24 * HOUR;
    // All drained yesterday, over 31 min; the alert about it fires now.
    const warned = names.map((host) =>
      makeAlert({ name: 'SlurmNodeWarning', host, since: NOW - MINUTE })
    );
    const all = names.map((name, i) => drained(name, day + i * MINUTE));
    expect(ages({ hosts: all, alerts: warned })).toEqual([
      ['SlurmNodeWarning', day + 31 * MINUTE, false],
    ]);

    // One drained three weeks ago, in a rack that fell 5 min ago: it stays in the rack's item.
    const fell = NOW - 5 * MINUTE;
    const rack = names.map((name) => makeHost(name, { rack: 'r05' }));
    rack[6] = { ...drained('c007', NOW - 21 * 24 * HOUR), rack: 'r05' };
    const items = itemsOfCase({ hosts: rack, alerts: names.map((name) => nodeDown(name, fell)) });
    expect(items.map((i) => [i.title, i.hosts.length, i.start])).toEqual([
      ['Rack r05 is down', 32, fell],
    ]);
  });

  it('that nobody knows does not count in its group', () => {
    const failing = { latched: true, failed: ['ssh_check_dmesg_errors'] };
    const hosts = [
      { ...drained('c001', null), ...failing },
      { ...drained('c002', NOW - 3 * HOUR), ...failing },
      { ...drained('c003', NOW - 2 * HOUR), ...failing },
    ];
    expect(ages({ hosts })).toEqual([['Kernel errors (dmesg)', NOW - 2 * HOUR, false]]);
  });
});

describe('grouping', () => {
  it('5 min joins, 5 min 1 s starts a new group, a chain over 12 min gives three groups', () => {
    const t0 = NOW - HOUR;
    const loads = (times: Record<string, number>) => ({
      hosts: Object.keys(times).map((name) => makeHost(name)),
      alerts: Object.entries(times).map(([name, at]) => highLoad(name, at)),
    });
    const groups = (c: Case) => itemsOfCase(c).map((i) => [i.hosts, i.start]);
    expect(
      groups(loads({ c001: t0, c002: t0 + 5 * MINUTE, c003: t0 + 5 * MINUTE + 1000 }))
    ).toEqual([
      [['c001', 'c002'], t0],
      [['c003'], t0 + 5 * MINUTE + 1000],
    ]);
    // Anchored on the group's first node, not chained: one every 2 min.
    const chain = loads(
      Object.fromEntries(expand('c[001-007]').map((name, i) => [name, t0 + i * 2 * MINUTE]))
    );
    expect(groups(chain)).toEqual([
      [['c001', 'c002', 'c003'], t0],
      [['c004', 'c005', 'c006'], t0 + 6 * MINUTE],
      [['c007'], t0 + 12 * MINUTE],
    ]);
    // The window is a setting.
    expect(groups({ ...chain, config: { stormWindowMin: 10 } }).map(([hosts]) => hosts)).toEqual([
      ['c001', 'c002', 'c003', 'c004', 'c005', 'c006'],
      ['c007'],
    ]);
  });

  it('groups by time, and lists its nodes in inventory order', () => {
    const items = itemsOfCase({
      hosts: makeHosts('c[001-003]'),
      alerts: [
        highLoad('c003', NOW - 3 * MINUTE),
        highLoad('c001', NOW - MINUTE),
        highLoad('c002', NOW - 2 * MINUTE),
      ],
    });
    expect(items.map((i) => [i.title, i.hosts, i.start])).toEqual([
      ['NodeHighLoad', ['c001', 'c002', 'c003'], NOW - 3 * MINUTE],
    ]);
  });

  it('maintenance groups by who, reason and window', () => {
    const t0 = NOW - 2 * HOUR;
    const items = itemsOfCase({
      hosts: makeHosts('c[001-005]'),
      maintenance: {
        c001: { since: t0, by: 'jdoe', reason: 'DIMM swap' },
        c002: { since: t0 + 3 * MINUTE, by: 'jdoe', reason: 'DIMM swap' },
        c003: { since: t0 + 20 * MINUTE, by: 'jdoe', reason: 'DIMM swap' },
        c004: { since: t0, by: 'alice', reason: 'DIMM swap' },
        c005: { since: t0, by: 'jdoe', reason: 'PSU swap' },
      },
    });
    expect(byNode(items).map((i) => [i.hosts, i.kind, i.title, i.maintenance])).toEqual([
      [
        ['c001', 'c002'],
        'maintenance',
        'DIMM swap',
        { by: 'jdoe', reason: 'DIMM swap', since: t0 },
      ],
      [
        ['c003'],
        'maintenance',
        'DIMM swap',
        { by: 'jdoe', reason: 'DIMM swap', since: t0 + 20 * MINUTE },
      ],
      [['c004'], 'maintenance', 'DIMM swap', { by: 'alice', reason: 'DIMM swap', since: t0 }],
      [['c005'], 'maintenance', 'PSU swap', { by: 'jdoe', reason: 'PSU swap', since: t0 }],
    ]);
  });

  it('a signal with no time takes its first-seen time', () => {
    const drained = (name: string, at: number | null) =>
      makeHost(name, { slurm: 'drain', slurmReason: '[jdoe] IB link', slurmReasonAt: at });
    const c: Case = {
      hosts: [
        drained('c001', null),
        drained('c002', NOW - 38 * MINUTE),
        drained('c003', null),
        // A failed check whose Error event is gone: no time of its own either.
        makeHost('c004', { latched: true, failed: ['ssh_check_dmesg_errors'] }),
        // Stale: not a signal, so not sent.
        {
          ...drained('c005', null),
          packs: { supervision: 'ok', operation: 'ok', slurm: 'unknown' },
        },
      ],
      board: makeBoard({
        firstSeen: {
          'c001|slurm:drain:IB link': NOW - 40 * MINUTE,
          'c004|check:ssh_check_dmesg_errors': NOW - 15 * MINUTE,
        },
      }),
    };
    const { snapshot, items } = run(c);
    expect(untimedKeys(snapshot)).toEqual([
      'c001|slurm:drain:IB link',
      'c003|slurm:drain:IB link',
      'c004|check:ssh_check_dmesg_errors',
    ]);
    // c001's first-seen time goes into the window like any other: c002 joins it. c003 was never
    // seen yet: the snapshot's time, said to be one.
    expect(byNode(items).map((i) => [i.hosts, i.start, i.startIsFallback])).toEqual([
      [['c001', 'c002'], NOW - 40 * MINUTE, false],
      [['c003'], NOW, true],
      [['c004'], NOW - 15 * MINUTE, false],
    ]);
    // Each node's signal says so too: a first-seen time is its own, the snapshot's is not.
    expect(
      items.flatMap((i) => [...i.signals.values()].map((s) => [s.host, s.at, s.atIsFallback]))
    ).toEqual(
      expect.arrayContaining([
        ['c001', NOW - 40 * MINUTE, false],
        ['c002', NOW - 38 * MINUTE, false],
        ['c003', NOW, true],
        ['c004', NOW - 15 * MINUTE, false],
      ])
    );
  });

  it("a viewer's untimed signal starts at the snapshot's time, said to be a fallback", () => {
    // A viewer's board has no first-seen times: their keys carry Slurm reasons.
    const viewer = makeBoard({ me: { user: 'guest', lastVisit: null } });
    const hosts = [
      makeHost('c001', { slurm: 'drain', slurmReason: '[jdoe] IB link', slurmReasonAt: null }),
      makeHost('c002', { slurm: 'drain', slurmReason: '[jdoe] PSU', slurmReasonAt: NOW - HOUR }),
    ];
    expect(
      byNode(itemsOfCase({ hosts, board: viewer })).map((i) => [
        i.title,
        i.start,
        i.startIsFallback,
      ])
    ).toEqual([
      ['Slurm: drained, IB link', NOW, true],
      ['Slurm: drained, PSU', NOW - HOUR, false],
    ]);
  });

  it('a node Supervision says is in maintenance, with no detail read yet, still gives its maintenance', () => {
    const host = makeHost('c001', {
      packs: { supervision: 'maintenance', operation: 'ok', slurm: 'ok' },
      slurm: 'drain',
      slurmReason: '[jdoe] DIMM swap',
      slurmReasonAt: NOW - HOUR,
    });
    const snapshot = makeSnapshot({ hosts: [host] });
    const items = itemsOf(snapshot, snapshot.board, new Map(), DEFAULT_OPERATIONS, HOST_DOWN);
    expect(items.map((i) => [i.kind, i.title, i.publicTitle, i.start, i.startIsFallback])).toEqual([
      ['maintenance', 'In maintenance', 'In maintenance', NOW, true],
    ]);
    // Its time comes with its detail: it is not one to report.
    expect(untimedKeys(snapshot)).toEqual([]);
  });
});

describe('the rack rule', () => {
  const R05 = 'c[129-160]';
  const rack = (ns: string, name: string) => makeHosts(ns, { rack: name });
  const downOn = (ns: string) => expand(ns).map((name) => nodeDown(name));
  const dmesgOn = (hosts: Host[], ns: string) => {
    const names = new Set(expand(ns));
    return hosts.map((h) =>
      names.has(h.name) ? { ...h, latched: true, failed: ['ssh_check_dmesg_errors'] } : h
    );
  };
  const named = (items: Item[]) =>
    items.map((i) => [i.title, i.publicTitle, i.racks, i.hosts.length]);

  it('24 of 32 is not named, 25 is', () => {
    const hosts = rack(R05, 'r05');
    expect(named(itemsOfCase({ hosts, alerts: downOn('c[129-152]') }))).toEqual([
      ['Node down', 'Node down', [], 24],
    ]);
    expect(named(itemsOfCase({ hosts, alerts: downOn('c[129-153]') }))).toEqual([
      ['Rack r05 is down', 'Rack r05 is down', ['r05'], 25],
    ]);
    expect(named(itemsOfCase({ hosts: dmesgOn(hosts, 'c[129-153]') }))).toEqual([
      ['Kernel errors (dmesg) in rack r05', 'Kernel errors (dmesg) in rack r05', ['r05'], 25],
    ]);
    // The share is a setting.
    expect(
      named(itemsOfCase({ hosts, alerts: downOn('c[129-153]'), config: { stormRackPercent: 80 } }))
    ).toEqual([['Node down', 'Node down', [], 25]]);
  });

  // Three racks of 32: r05, r06 and r07.
  const threeRacks = () => [
    ...rack(R05, 'r05'),
    ...rack('c[161-192]', 'r06'),
    ...rack('c[193-224]', 'r07'),
  ];

  it('two racks share a row, "Racks r05, r06 are down", and the 3 nodes elsewhere have theirs', () => {
    const hosts = threeRacks();
    const down = itemsOfCase({ hosts, alerts: downOn('c[129-195]') });
    expect(named(down)).toEqual([
      ['Racks r05, r06 are down', 'Racks r05, r06 are down', ['r05', 'r06'], 64],
      ['Node down', 'Node down', [], 3],
    ]);
    expect(down.map((i) => fold(i.hosts))).toEqual(['c[129-192]', 'c[193-195]']);
    expect(named(itemsOfCase({ hosts: dmesgOn(hosts, 'c[129-195]') }))).toEqual([
      [
        'Kernel errors (dmesg) in racks r05, r06',
        'Kernel errors (dmesg) in racks r05, r06',
        ['r05', 'r06'],
        64,
      ],
      ['Kernel errors (dmesg)', 'Kernel errors (dmesg)', [], 3],
    ]);
  });

  it('names its racks in the order of the inventory, not of their times', () => {
    const alerts = [
      ...expand('c[161-192]').map((name) => nodeDown(name, NOW - 11 * MINUTE)),
      ...downOn(R05),
    ];
    expect(named(itemsOfCase({ hosts: threeRacks(), alerts }))).toEqual([
      ['Racks r05, r06 are down', 'Racks r05, r06 are down', ['r05', 'r06'], 64],
    ]);
  });

  it('a rack and the nodes elsewhere have each their own age', () => {
    const alerts = [
      ...expand(R05).map((name) => nodeDown(name, NOW - 8 * MINUTE)),
      ...downOn('c[161-163]'),
    ];
    const items = itemsOfCase({ hosts: threeRacks(), alerts });
    expect(items.map((i) => [i.title, fold(i.hosts), i.start])).toEqual([
      ['Node down', 'c[161-163]', NOW - 10 * MINUTE],
      ['Rack r05 is down', R05, NOW - 8 * MINUTE],
    ]);
  });

  // Each node set down so many minutes after the first one.
  const fell = (times: Record<string, number>) =>
    Object.entries(times).flatMap(([ns, min]) =>
      expand(ns).map((name) => nodeDown(name, NOW - HOUR + min * MINUTE))
    );
  const rows = (items: Item[]) =>
    items.map((i) => [i.title, fold(i.hosts), (i.start - NOW + HOUR) / MINUTE]);

  it('a rack is named whatever fell just before it', () => {
    const elsewhere = { 'c[161-163]': 0, 'c[129-152]': 4, 'c[153-160]': 6 };
    expect(rows(itemsOfCase({ hosts: threeRacks(), alerts: fell(elsewhere) }))).toEqual([
      ['Node down', 'c[161-163]', 0],
      ['Rack r05 is down', R05, 4],
    ]);
    // Its own node too, which then stays out of its window.
    const itsOwn = { c129: 0, 'c[130-152]': 4, 'c[153-160]': 6 };
    expect(rows(itemsOfCase({ hosts: threeRacks(), alerts: fell(itsOwn) }))).toEqual([
      ['Node down', 'c129', 0],
      ['Rack r05 is down', 'c[130-160]', 4],
    ]);
  });

  it('a named rack keeps its nodes and its age when others fall later', () => {
    const first = { 'c[129-130]': 0, 'c[131-154]': 4 };
    const row = ['Rack r05 is down', 'c[129-154]', 0];
    expect(rows(itemsOfCase({ hosts: threeRacks(), alerts: fell(first) }))).toEqual([row]);
    const later = fell({ ...first, 'c[155-160]': 6 });
    expect(rows(itemsOfCase({ hosts: threeRacks(), alerts: later }))).toEqual([
      row,
      ['Node down', 'c[155-160]', 6],
    ]);
  });

  it('a rack that falls slowly is not named', () => {
    // A node every 30 s: 11 of 32 at most in 5 min.
    const slow = Object.fromEntries(expand(R05).map((name, i) => [name, i / 2]));
    expect(named(itemsOfCase({ hosts: threeRacks(), alerts: fell(slow) }))).toEqual([
      ['Node down', 'Node down', [], 11],
      ['Node down', 'Node down', [], 11],
      ['Node down', 'Node down', [], 10],
    ]);
  });

  it('racks share a row when they start to fall within the window of the first, not chained', () => {
    const together = { [R05]: 0, 'c[161-184]': 4, 'c[185-192]': 6 };
    expect(rows(itemsOfCase({ hosts: threeRacks(), alerts: fell(together) }))).toEqual([
      ['Racks r05, r06 are down', 'c[129-192]', 0],
    ]);
    const cascade = { [R05]: 0, 'c[161-192]': 4, 'c[193-224]': 8 };
    expect(rows(itemsOfCase({ hosts: threeRacks(), alerts: fell(cascade) }))).toEqual([
      ['Racks r05, r06 are down', 'c[129-192]', 0],
      ['Rack r07 is down', 'c[193-224]', 8],
    ]);
  });

  it('racks go by when each falls, not by a node that fell before', () => {
    const alerts = fell({ c129: 0, 'c[161-192]': 2, 'c[130-160]': 8 });
    expect(rows(itemsOfCase({ hosts: threeRacks(), alerts }))).toEqual([
      ['Node down', 'c129', 0],
      ['Rack r06 is down', 'c[161-192]', 2],
      ['Rack r05 is down', 'c[130-160]', 8],
    ]);
  });

  it('a rack does not start the window of the nodes elsewhere', () => {
    const alerts = fell({ [R05]: 0, c161: 4, c193: 7 });
    expect(rows(itemsOfCase({ hosts: threeRacks(), alerts }))).toEqual([
      ['Rack r05 is down', R05, 0],
      ['Node down', 'c[161,193]', 4],
    ]);
  });

  it('a rack is not silenced with the nodes elsewhere', () => {
    const endsAt = NOW + HOUR;
    const silenced = expand('c[161-163]').map((name) => ({
      ...nodeDown(name),
      state: 'silenced' as const,
      silencedBy: ['s-1'],
    }));
    const items = itemsOfCase({
      hosts: threeRacks(),
      alerts: [...downOn(R05), ...silenced],
      silences: [silence({ id: 's-1', endsAt })],
    });
    expect(items.map((i) => [i.title, i.silencedUntil])).toEqual([
      ['Rack r05 is down', null],
      ['Node down', endsAt],
    ]);
  });

  it('a rack of one host is never whole', () => {
    const hosts = [makeHost('c001', { rack: 'r01' }), makeHost('c002', { rack: 'r02' })];
    expect(named(itemsOfCase({ hosts, alerts: downOn('c[001-002]') }))).toEqual([
      ['Node down', 'Node down', [], 2],
    ]);
  });

  it('r00 counts all its hosts, whatever their type', () => {
    const r00 = [
      ...makeHosts('mg[1-2]', { rack: 'r00', group: 'fn_management', slurm: null }),
      ...makeHosts('login[1-4]', { rack: 'r00', group: 'fn_login', slurm: null }),
      ...makeHosts('mds[1-2],io[01-24]', { rack: 'r00', group: 'fn_storage', slurm: null }),
      ...makeHosts('svc[1-8]', { rack: 'r00', group: 'fn_service', slurm: null }),
    ];
    // Every storage host, but 26 of the 40 hosts of the rack.
    expect(named(itemsOfCase({ hosts: r00, alerts: downOn('mds[1-2],io[01-24]') }))).toEqual([
      ['Node down', 'Node down', [], 26],
    ]);
    expect(
      named(itemsOfCase({ hosts: r00, alerts: downOn('mds[1-2],io[01-24],login[1-4],svc1') }))
    ).toEqual([['Rack r00 is down', 'Rack r00 is down', ['r00'], 31]]);
  });

  it('hosts with no rack are no storm, and have their row beside the rack', () => {
    const none = makeHosts(R05, { rack: null });
    expect(named(itemsOfCase({ hosts: none, alerts: downOn(R05) }))).toEqual([
      ['Node down', 'Node down', [], 32],
    ]);
    expect(named(itemsOfCase({ hosts: dmesgOn(none, R05) }))).toEqual([
      ['Kernel errors (dmesg)', 'Kernel errors (dmesg)', [], 32],
    ]);
    const some = [...rack(R05, 'r05'), ...makeHosts('c[161-163]', { rack: null })];
    const items = itemsOfCase({ hosts: some, alerts: downOn('c[129-163]') });
    expect(named(items)).toEqual([
      ['Rack r05 is down', 'Rack r05 is down', ['r05'], 32],
      ['Node down', 'Node down', [], 3],
    ]);
    // A link to a node, made before the split, opens the row that has it now.
    expect(itemOfHost(items, 'c129')).toBe(items[0]);
    expect(itemOfHost(items, 'c161')).toBe(items[1]);
  });

  it('a maintenance item is never named by its rack, nor split by it', () => {
    const hosts = [...rack(R05, 'r05'), ...makeHosts('c[161-163]', { rack: null })];
    const maintenance = Object.fromEntries(
      hosts.map((h) => [h.name, { since: NOW - HOUR, by: 'jdoe', reason: 'PDU swap' }])
    );
    expect(named(itemsOfCase({ hosts, maintenance }))).toEqual([
      ['PDU swap', 'In maintenance', [], 35],
    ]);
  });

  it('a claimed group keeps its rack name', () => {
    const board = makeBoard({
      claims: [{ id: 'c-1', hosts: expand('c[129-140]'), by: 'jdoe', since: NOW - MINUTE }],
    });
    expect(named(itemsOfCase({ hosts: rack(R05, 'r05'), alerts: downOn(R05), board }))).toEqual([
      ['Rack r05 is down', 'Rack r05 is down', ['r05'], 32],
    ]);
  });
});

describe('a held plan', () => {
  const SINCE = NOW - 2 * HOUR;
  // How the plan p-9 by jdoe signs the maintenance it starts, as bbui.
  const SIGNED = 'BIOS 2.19 update (plan p-9, jdoe)';
  const plan = (over: Partial<Plan> = {}): Plan => ({
    id: 'p-9',
    kind: 'update',
    hosts: expand('c[065-068]'),
    reason: 'BIOS 2.19 update',
    drainAt: SINCE,
    startsAt: SINCE,
    endsAt: NOW - HOUR,
    assignee: 'jdoe',
    by: 'jdoe',
    at: SINCE - HOUR,
    state: 'held',
    held: ['c066', 'c067'],
    drained: null,
    maintained: [],
    failed: [],
    ...over,
  });
  const inPlan = { since: SINCE, by: 'bbui', reason: SIGNED };
  const titles = (c: Case) =>
    byNode(itemsOfCase(c)).map((i) => [fold(i.hosts), i.kind, i.title, i.publicTitle]);

  it('titles the nodes it left in maintenance "Plan ended: still fails" and their first failed check; the public title stays "In maintenance"', () => {
    expect(
      titles({
        hosts: [
          makeHost('c066'),
          makeHost('c067', {
            failed: ['ssh_check_dmesg_errors', 'ssh_check_ib_errors'],
            latched: false,
          }),
        ],
        maintenance: { c066: inPlan, c067: inPlan },
        board: makeBoard({ plans: [plan()] }),
      })
    ).toEqual([
      [
        'c[066-067]',
        'maintenance',
        'Plan ended: still fails Kernel errors (dmesg)',
        'In maintenance',
      ],
    ]);
  });

  it('with no check failing now, reads "Plan ended: still fails"', () => {
    expect(
      titles({
        hosts: [makeHost('c066')],
        maintenance: { c066: inPlan },
        board: makeBoard({ plans: [plan()] }),
      })
    ).toEqual([['c066', 'maintenance', 'Plan ended: still fails', 'In maintenance']]);
  });

  it('reads "Plan ended: not checked" when no check fails and one was not checked', () => {
    const NOT_CHECKED = { notChecked: ['check_prometheus@node_temperature'] };
    const titled = (over: Partial<Host>) =>
      titles({
        hosts: [makeHost('c066', { ...NOT_CHECKED, ...over })],
        maintenance: { c066: inPlan },
        board: makeBoard({ plans: [plan()] }),
      })[0][2];
    expect(titled({})).toBe('Plan ended: not checked');
    expect(titled({ noneChecked: true })).toBe('Plan ended: not checked');
    // An error that nobody acknowledged holds it too.
    expect(titled({ latched: true })).toBe('Plan ended: still fails');
    expect(titled({ failed: ['ssh_check_dmesg_errors'] })).toBe(
      'Plan ended: still fails Kernel errors (dmesg)'
    );
  });

  it('reads "Plan ended: a step failed" for one that a step failed on, though a probe was not checked', () => {
    const titled = (over: Partial<Host>) =>
      titles({
        hosts: [makeHost('c066', over)],
        maintenance: { c066: inPlan },
        board: makeBoard({ plans: [plan({ failed: ['c066'] })] }),
      })[0][2];
    expect(titled({})).toBe('Plan ended: a step failed');
    expect(titled({ notChecked: ['check_prometheus@node_temperature'] })).toBe(
      'Plan ended: a step failed'
    );
    // What still fails is what holds it now.
    expect(titled({ failed: ['ssh_check_dmesg_errors'] })).toBe(
      'Plan ended: still fails Kernel errors (dmesg)'
    );
  });

  it('keeps the reason while the plan runs, and on a maintenance someone started since on a held node', () => {
    const failing = { failed: ['ssh_check_dmesg_errors'] };
    // Running: its nodes are in its maintenance, nothing is held yet.
    expect(
      titles({
        hosts: [makeHost('c066', failing)],
        maintenance: { c066: inPlan },
        board: makeBoard({ plans: [plan({ state: 'running', held: [] })] }),
      })
    ).toEqual([['c066', 'maintenance', SIGNED, 'In maintenance']]);
    // alice ended the plan's maintenance on c066 and started her own: it is hers.
    expect(
      titles({
        hosts: [makeHost('c066', failing)],
        maintenance: { c066: { since: NOW - 10 * MINUTE, by: 'alice', reason: 'DIMM A1 swap' } },
        board: makeBoard({ plans: [plan()] }),
      })
    ).toEqual([['c066', 'maintenance', 'DIMM A1 swap', 'In maintenance']]);
  });

  it('keeps the reason on a node the plan signed but did not hold, alone or with a node it held', () => {
    const failing = { failed: ['ssh_check_dmesg_errors'] };
    // c065 is in the plan and in its maintenance, but not in its held list.
    expect(
      titles({
        hosts: [makeHost('c065', failing)],
        maintenance: { c065: inPlan },
        board: makeBoard({ plans: [plan()] }),
      })
    ).toEqual([['c065', 'maintenance', SIGNED, 'In maintenance']]);
    // In one item with c066, which the plan held: the title speaks for both, so the reason stays.
    expect(
      titles({
        hosts: [makeHost('c065', failing), makeHost('c066', failing)],
        maintenance: { c065: inPlan, c066: inPlan },
        board: makeBoard({ plans: [plan()] }),
      })
    ).toEqual([['c[065-066]', 'maintenance', SIGNED, 'In maintenance']]);
  });
});

describe('viewers', () => {
  it('the public title of a maintenance is "In maintenance", of a drain "Slurm: drained"', () => {
    const reasons = [
      'DIMM B2 swap',
      'IB link flapping',
      'Not responding',
      'cable cut by facilities',
    ];
    const items = itemsOfCase({
      hosts: [
        makeHost('c001', {
          slurm: 'drain',
          slurmReason: '[jdoe] DIMM B2 swap',
          slurmReasonAt: NOW,
        }),
        makeHost('c002', {
          slurm: 'drain',
          slurmReason: '[mlefevre] IB link flapping',
          slurmReasonAt: NOW,
        }),
        makeHost('c003', { slurm: 'down', slurmReason: 'Not responding', slurmReasonAt: NOW }),
        ...makeHosts('c[129-160]', {
          rack: 'r05',
          slurm: 'down',
          slurmReason: 'cable cut by facilities',
          slurmReasonAt: NOW,
        }),
      ],
      maintenance: { c001: { since: NOW, by: 'jdoe', reason: 'DIMM B2 swap' } },
    });
    expect(byNode(items).map((i) => [i.title, i.publicTitle])).toEqual([
      ['DIMM B2 swap', 'In maintenance'],
      ['Slurm: drained, IB link flapping', 'Slurm: drained'],
      ['Slurm: down, Not responding', 'Slurm: down'],
      ['Slurm: down, cable cut by facilities in rack r05', 'Slurm: down in rack r05'],
    ]);
    const shown = items.flatMap((i) => [
      i.publicTitle,
      ...i.also.map((a) => a.label),
      ...[...i.signals.values()].flatMap((s) => [s.publicLabel, s.also]),
    ]);
    for (const text of shown) for (const reason of reasons) expect(text).not.toContain(reason);
    // c001's drain, under its maintenance, is listed by its name only.
    expect(items.find((i) => i.kind === 'maintenance')!.also).toEqual([
      { label: 'Slurm drained', count: 1 },
    ]);
  });
});

describe('itemOfHost', () => {
  it('itemOfHost finds the item by another node after its first node recovers', () => {
    const hosts = makeHosts('c[129-135]');
    const before = itemsOfCase({ hosts, alerts: expand('c[129-135]').map((n) => nodeDown(n)) });
    expect(fold(itemOfHost(before, 'c131')!.hosts)).toBe('c[129-135]');
    const after = itemsOfCase({ hosts, alerts: expand('c[130-135]').map((n) => nodeDown(n)) });
    expect(fold(itemOfHost(after, 'c131')!.hosts)).toBe('c[130-135]');
    expect(itemOfHost(after, 'c129')).toBeUndefined();
  });
});

describe('the seeded world', () => {
  it('the seeded world gives these items', () => {
    const { snapshot, board, details } = seededOps();
    const items = itemsOf(snapshot, board, details, DEFAULT_OPERATIONS, HOST_DOWN);
    expect(
      byNode(items).map((i) => [fold(i.hosts), i.kind, i.title, i.start, i.silencedUntil])
    ).toEqual([
      ['c017', 'issue', 'Kernel errors (dmesg)', NOW - 3 * HOUR, null],
      ['c098', 'issue', 'Slurm: drained, IB link flapping, investigating', NOW - 26 * HOUR, null],
      ['c145', 'issue', 'Services running (services)', NOW - 41 * MINUTE, null],
      ['c[211-212]', 'maintenance', 'DIMM B2 swap', NOW - 2 * HOUR, null],
      ['c330', 'issue', 'BMC answers (bmc)', NOW - 2.2 * HOUR, null],
      ['g013', 'maintenance', 'GPU firmware update', NOW - 5 * HOUR, null],
      ['io07', 'issue', 'Disk health (SMART) (disk_smart)', NOW - 52 * MINUTE, null],
      ['io11', 'issue', 'LustreOSTSpaceLow', NOW - 7 * HOUR, null],
      ['login3', 'issue', 'NodeHighLoad', NOW - 18 * MINUTE, null],
      ['svc4', 'issue', 'NodeClockSkew', NOW - 3 * HOUR, NOW + 4 * HOUR],
    ]);
    const on = (host: string) => items.find((i) => i.hosts[0] === host)!;
    expect(on('c211').also).toEqual([
      { label: 'Slurm drained', count: 2 },
      { label: 'Node down', count: 1 },
    ]);
    expect(on('c017').also).toEqual([
      { label: 'BlueBanquiseHostError', count: 1 },
      { label: 'Slurm drained', count: 1 },
    ]);
    // SlurmNodesDrainedLong is about no host; every seeded signal has a time of its own.
    expect(hostlessFiring(snapshot)).toBe(1);
    expect(untimedKeys(snapshot)).toEqual([]);
  });
});

describe('the rack scenario', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it(
    'the rack scenario: after step 1, one item "Rack r05 is down", c[129-160], 32 nodes; after power returns, "SSH reachable (ssh) in rack r05"; after step 5, none of the rack',
    () => {
      const play = playScenario('rack');
      const r05 = new Set(expand('c[129-160]'));
      const onRack = () => {
        const { snapshot, board, details } = play.ops();
        return itemsOf(snapshot, board, details, DEFAULT_OPERATIONS, HOST_DOWN).filter((i) =>
          i.hosts.some((h) => r05.has(h))
        );
      };
      play.step(1);
      expect(onRack().map((i) => [i.title, fold(i.hosts), i.hosts.length, i.also])).toEqual([
        [
          'Rack r05 is down',
          'c[129-160]',
          32,
          [
            { label: 'SSH reachable', count: 32 },
            // on_fail drained them all but c145, latched before the scenario.
            { label: 'Slurm drained', count: 31 },
            { label: 'Slurm down', count: 1 },
          ],
        ],
      ]);
      // Step 2 only shows the Alerts page; step 3 brings the power back, and the nodes boot. The
      // rack's errors stay latched under the check that failed first without power, the SSH gate.
      // c145 was latched before the power loss, so no Error event names its ssh check: it takes
      // the time the UI first saw it, with the rack.
      play.step(2);
      expect(onRack().map((i) => [i.title, fold(i.hosts)])).toEqual([
        ['SSH reachable (ssh) in rack r05', 'c[129-160]'],
      ]);
      // Acknowledged and resumed: the rack's item is over. c145's service failed before it all,
      // and still does: its seeded item is back.
      play.step(2);
      expect(onRack().map((i) => [i.title, fold(i.hosts)])).toEqual([
        ['Services running (services)', 'c145'],
      ]);
      play.unsubscribe();
    },
    SCENARIO_TIMEOUT
  );
});

describe('the planned maintenance scenario', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it(
    'a node made to fail stays in maintenance and shows in Now: "Plan ended: still fails Kernel errors (dmesg)"',
    () => {
      const play = playScenario('plan');
      const planned = new Set(expand('c[065-068]'));
      const onPlan = () => {
        const { snapshot, board, details } = play.ops();
        return itemsOf(snapshot, board, details, DEFAULT_OPERATIONS, HOST_DOWN)
          .filter((i) => i.hosts.some((h) => planned.has(h)))
          .map((i) => [i.kind, fold(i.hosts), i.title, i.publicTitle]);
      };
      // Started: the four are in the plan's maintenance, under its signed reason.
      play.step(2);
      const id = play.source
        .getSnapshot()
        .board.plans.find((p) => p.reason === 'BIOS 2.19 update')!.id;
      expect(onPlan()).toEqual([
        ['maintenance', 'c[065-068]', `BIOS 2.19 update (plan ${id}, jdoe)`, 'In maintenance'],
      ]);
      // c066's kernel log fills with errors, and still does at the end's probe.
      simHost(play.world, 'c066').faults.ssh_check_dmesg_errors =
        'EXT4-fs error (device nvme0n1p3)';
      play.step(1);
      expect(onPlan()).toEqual([
        ['maintenance', 'c066', 'Plan ended: still fails Kernel errors (dmesg)', 'In maintenance'],
      ]);
      play.unsubscribe();
    },
    SCENARIO_TIMEOUT
  );
});

describe('what the routes of a host in maintenance add', () => {
  const host = makeHost('c001', {
    latched: true,
    packs: { supervision: 'maintenance', operation: 'ok', slurm: 'ok' },
  });
  const read = maintenanceDetail(host, { since: NOW - HOUR, by: 'jdoe', reason: 'DIMM swap' });
  const itemWith = (detail: HostDetail) => {
    const snapshot = makeSnapshot({ hosts: [host] });
    const details = new Map([[host.name, detail]]);
    return itemsOf(snapshot, snapshot.board, details, DEFAULT_OPERATIONS, HOST_DOWN)[0]!;
  };

  it('its events name the check of its latched error', () => {
    const events = [errorEvent('c001', NOW - 2 * HOUR, ['ssh_check_dmesg_errors'])];
    expect(itemWith({ ...read, events }).also).toEqual([{ label: 'Kernel errors', count: 1 }]);
    expect(itemWith(read).also).toEqual([{ label: 'Latched error', count: 1 }]);
  });

  it('a maintenance that Supervision gives no start of has no age, and keeps its author', () => {
    const item = itemWith(maintenanceDetail(host, { since: null, by: 'alice', reason: 'BIOS' }));
    expect([item.startIsFallback, item.start, item.maintenance]).toEqual([
      true,
      NOW,
      { since: NOW, by: 'alice', reason: 'BIOS' },
    ]);
  });
});

describe('a latched host whose check was not checked at the last pass', () => {
  const [DMESG, BMC] = ['ssh_check_dmesg_errors', 'check_bmc'];
  const latched = (over: Partial<Host>) =>
    makeHost('c001', {
      latched: true,
      packs: { supervision: 'error', operation: 'ok', slurm: 'ok' },
      ...over,
    });
  // A live site gives no Supervision event of a host in error, so the board alone dates it.
  const seen = NOW - 3 * HOUR;
  const board = makeBoard({ firstSeen: { [`c001|check:${DMESG}`]: seen } });
  const itemIn = (over: Partial<Host>, withBoard = board) => {
    const snapshot = makeSnapshot({ hosts: [latched(over)], board: withBoard });
    const [item, ...more] = itemsOf(snapshot, withBoard, new Map(), DEFAULT_OPERATIONS, HOST_DOWN);
    expect(more).toEqual([]);
    return {
      cause: item!.signals.get('c001')!.cause,
      start: item!.start,
      keys: untimedKeys(snapshot),
    };
  };
  const before = itemIn({ failed: [DMESG] });

  it('stays the same issue, with the same start', () => {
    expect(before).toEqual({
      cause: `check:${DMESG}`,
      start: seen,
      keys: [`c001|check:${DMESG}`],
    });
    expect(itemIn({ notChecked: [BMC, DMESG] })).toEqual(before);
  });

  it('is a latched error once the check passes, or when nobody saw it fail', () => {
    expect(itemIn({}).cause).toBe('check:latched');
    expect(itemIn({ notChecked: [BMC] }).cause).toBe('check:latched');
    expect(itemIn({ notChecked: [DMESG] }, makeBoard()).cause).toBe('check:latched');
  });

  it('is named by its last error where that is read', () => {
    const events = [errorEvent('c001', NOW - HOUR, [BMC])];
    const snapshot = makeSnapshot({ hosts: [latched({ notChecked: [DMESG] })], board, events });
    const [item] = itemsOf(snapshot, board, new Map(), DEFAULT_OPERATIONS, HOST_DOWN);
    expect(item!.signals.get('c001')!.cause).toBe(`check:${BMC}`);
  });
});

describe('endedKeys', () => {
  const DMESG = 'check:ssh_check_dmesg_errors';
  const DRAIN = 'slurm:drain:IB link';
  // A pack refreshes every 30 s: what it says is of the last 90 s.
  const SURE = NOW - 90_000;

  /** Whether the failure of `cause` on c001, first seen at `seen`, is over. */
  function isOver(cause: string, over: Partial<Host>, more: Partial<Case> = {}, seen = NOW - HOUR) {
    const board = makeBoard({ firstSeen: { [`c001|${cause}`]: seen } });
    const { snapshot } = run({ hosts: [makeHost('c001', over)], board, ...more });
    const ended = endedKeys(snapshot);
    if (ended.length > 0) expect(ended).toEqual([{ key: `c001|${cause}`, at: SURE }]);
    return ended.length > 0;
  }
  const packs = (over: Partial<Host['packs']>) => ({
    packs: { supervision: 'ok', operation: 'ok', slurm: 'ok', ...over } as Host['packs'],
  });
  const error = packs({ supervision: 'error' });

  it('a check ends once it passes, behind another that fails too', () => {
    expect(isOver(DMESG, {})).toBe(true);
    expect(isOver(DMESG, { ...error, failed: ['check_bmc'] })).toBe(true);
    // It still fails, though the other gives the line its name.
    expect(isOver(DMESG, { ...error, failed: ['check_bmc', 'ssh_check_dmesg_errors'] })).toBe(
      false
    );
  });

  it('a check that Supervision did not run ends nothing', () => {
    expect(isOver(DMESG, { ...error, failed: ['ssh'] })).toBe(false);
    expect(isOver('check:ssh', { ...error, failed: ['ssh_check_dmesg_errors'] })).toBe(true);
    expect(isOver(DMESG, packs({ supervision: 'unknown' }))).toBe(false);
    expect(isOver(DMESG, { ...packs({ supervision: 'unknown' }), neverProbed: true })).toBe(false);
    expect(isOver(DMESG, packs({ supervision: 'maintenance' }))).toBe(false);
  });

  it('a check that passes goes on while the error it latched waits for an acknowledge', () => {
    const latched = { ...error, latched: true };
    expect(isOver(DMESG, latched)).toBe(false);
    expect(isOver('check:latched', latched)).toBe(false);
    expect(isOver('check:latched', {})).toBe(true);
    const by = (check: string) => ({ events: [errorEvent('c001', NOW - 2 * HOUR, [check])] });
    expect(isOver(DMESG, latched, by('ssh_check_dmesg_errors'))).toBe(false);
    // Another check latched it.
    expect(isOver(DMESG, latched, by('check_bmc'))).toBe(true);
  });

  it('a check that was not checked goes on: nothing says that it passes', () => {
    const notChecked = ['ssh_check_dmesg_errors'];
    expect(isOver(DMESG, { notChecked })).toBe(false);
    expect(isOver(DMESG, { ...error, failed: ['check_bmc'], notChecked })).toBe(false);
    // Another check latched the error.
    const events = [errorEvent('c001', NOW - 2 * HOUR, ['check_bmc'])];
    expect(isOver(DMESG, { ...error, latched: true, notChecked }, { events })).toBe(false);
    expect(isOver('check:check_bmc', { notChecked })).toBe(true);
  });

  it('a check that passes beside one that fails goes on until the list tells what is latched', () => {
    // The summary names what fails alone: whether an error is latched, the list says.
    const beside = { ...error, failed: ['check_bmc'] };
    const readAt = (asOf: number | null) => {
      const { reads } = makeSnapshot();
      return { reads: { ...reads, supervisionHosts: { asOf, failure: null } } };
    };
    for (const cause of [DMESG, 'check:latched']) {
      expect(isOver(cause, beside, readAt(null))).toBe(false);
      // Read before the check was seen to fail: the error may have latched since.
      expect(isOver(cause, beside, readAt(NOW - HOUR))).toBe(false);
      expect(isOver(cause, beside, readAt(NOW - HOUR + 1))).toBe(true);
      // With nothing that fails, the summary says it by itself.
      expect(isOver(cause, {}, readAt(null))).toBe(true);
    }
  });

  it('a drain or a down ends when the node is back in Slurm, whatever its reason became', () => {
    expect(isOver(DRAIN, { slurm: 'idle' })).toBe(true);
    expect(isOver('slurm:down:Not responding', { slurm: 'resuming' })).toBe(true);
    expect(isOver(DRAIN, { slurm: 'drain', slurmReason: '' })).toBe(false);
    expect(isOver(DRAIN, { slurm: 'down' })).toBe(false);
    // Slurm does not name the node, or says nothing fresh of it.
    expect(isOver(DRAIN, { slurm: null })).toBe(false);
    expect(isOver(DRAIN, { slurm: 'idle', ...packs({ slurm: 'unknown' }) })).toBe(false);
  });

  it('is not said of a key that another page may have seen since the pack was read', () => {
    expect(isOver(DMESG, {}, {}, SURE)).toBe(false);
    expect(isOver(DMESG, {}, {}, SURE - 1)).toBe(true);
  });

  it('is not said of a host that the inventory has no more', () => {
    expect(isOver(DMESG, {}, { hosts: [makeHost('c002')] })).toBe(false);
  });
});
