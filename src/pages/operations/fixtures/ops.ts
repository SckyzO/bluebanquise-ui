// Test helper of the Now tab: what its pure functions read. `seededOps` takes the seeded simulator
// through the source, as the screens get it; `playScenario` plays a Director scenario on it; the
// builders make a snapshot, a board or an item by hand, for the cases the seeds do not hold.
import { vi } from 'vitest';
import { wholeDetail, type WholeDetail } from '../../../data/fixtures/hosts';
import { readsAt } from '../../../data/fixtures/snapshot';
import { expand } from '../../../data/nodeset';
import type {
  Alert,
  Board,
  BoardEntry,
  Claim,
  ClusterEvent,
  Host,
  HostDetail,
  Maintenance,
  Snapshot,
  SourceId,
  SourceTile,
} from '../../../data/model';
import { inMaintenance } from '../../../data/production';
import { endedKeys, untimedKeys, type Signal } from '../../../data/signals';
import type { DataSource } from '../../../data/source';
import { createSimulatorSource } from '../../../sim';
import type { Scenario } from '../../../sim/scenarios';
import { createWorld, type World } from '../../../sim/world';
import type { Item } from '../types';

export const NOW = Date.UTC(2026, 11, 11, 9, 0, 0);
export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;

/** What `itemsOf` reads: the snapshot, its board, and the details of the nodes in maintenance. */
export interface Ops {
  snapshot: Snapshot;
  board: Board;
  details: ReadonlyMap<string, HostDetail>;
}

/** What a source gives the Now tab now. */
export function opsOf(source: Pick<DataSource, 'getSnapshot' | 'hostDetail'>): Ops {
  const snapshot = source.getSnapshot();
  const details = new Map<string, HostDetail>();
  for (const h of snapshot.hosts) {
    if (inMaintenance(h)) details.set(h.name, wholeDetail(source.hostDetail(h.name)));
  }
  return { snapshot, board: snapshot.board, details };
}

/** The seeded world at NOW, or a world a test prepared, through the simulator source. */
export function seededOps(world: World = createWorld(NOW)): Ops {
  return opsOf(createSimulatorSource(world));
}

/**
 * A Director scenario on the seeded world at NOW, as the presenter plays it, with the UI reporting
 * the untimed keys. Under fake timers set at NOW, by the caller's `beforeEach`: the source's clock
 * is the real one.
 */
export function playScenario(id: Scenario['id']) {
  // Its world, for a test that makes a node fail on the way.
  const world = createWorld(NOW);
  const source = createSimulatorSource(world);
  // A source nobody listens to does not tick.
  const unsubscribe = source.subscribe(() => {});
  source.director.select(id);
  // As the Shell does: the keys go to the store as soon as a snapshot shows them.
  const report = () => {
    const snapshot = source.getSnapshot();
    void source.store.reportFirstSeen(snapshot.now, untimedKeys(snapshot), endedKeys(snapshot));
  };
  return {
    source,
    world,
    /** The next `n` steps, each followed by `seconds` of the clock, tick by tick. */
    step(n = 1, seconds = 20) {
      for (let i = 0; i < n; i++) {
        source.director.next();
        report();
        for (let s = 0; s < seconds; s++) {
          vi.advanceTimersByTime(1000);
          report();
        }
      }
    },
    ops: () => opsOf(source),
    unsubscribe,
  };
}

// ─── By hand ─────────────────────────────────────────────────────────────────────

/**
 * A compute node in production, every pack fresh and happy with it; `over` bends it. In no rack:
 * a snapshot by hand holds a few hosts, so each would be most of its rack, which names its item.
 */
export function makeHost(name: string, over: Partial<Host> = {}): Host {
  return {
    name,
    group: 'fn_compute',
    rack: null,
    rackGroup: null,
    island: null,
    hw: 'hw_test',
    os: 'os_test',
    packs: { supervision: 'ok', operation: 'ok', slurm: 'ok' },
    fed: 'ok',
    hiddenError: false,
    latched: false,
    failed: [],
    notChecked: [],
    noneChecked: false,
    neverProbed: false,
    power: 'on',
    slurm: 'idle',
    draining: false,
    notResponding: false,
    slurmReason: '',
    slurmReasonAt: null,
    partitions: ['cpu'],
    ...over,
  };
}

/** `makeHost` for every node of a set: `makeHosts('c[129-160]', { rack: 'r05' })`. */
export function makeHosts(nodeset: string, over: Partial<Host> = {}): Host[] {
  return expand(nodeset).map((name) => makeHost(name, over));
}

export function makeAlert(over: Partial<Alert> & Pick<Alert, 'name'>): Alert {
  const { name, host = null, severity = 'warning' } = over;
  return {
    fp: `${name}|${host ?? ''}`,
    severity,
    host,
    labels: { alertname: name, severity, ...(host !== null && { host }) },
    summary: '',
    since: NOW,
    state: 'firing',
    silencedBy: [],
    ...over,
  };
}

/**
 * The Error event Supervision writes when a host latches: "Failed: ssh_check_dmesg_errors, drift".
 */
export function errorEvent(host: string, ts: number, checks: string[]): ClusterEvent {
  return {
    id: `supervision/${host}/${ts}`,
    ts,
    host,
    src: 'supervision',
    kind: 'Error',
    text: `Failed: ${checks.join(', ')}`,
    user: 'supervision',
  };
}

/** The detail of a node in maintenance, as `itemsOf` reads it: its maintenance only. */
export function maintenanceDetail(host: Host, maintenance: Maintenance): WholeDetail {
  const read = { asOf: NOW, failure: null };
  return {
    status: 'ready',
    host,
    inventory: {
      name: host.name,
      group: host.group,
      hw: host.hw,
      os: host.os,
      rack: host.rack,
      rackGroup: host.rackGroup,
      island: host.island,
      ip: '10.0.0.1',
      ibIp: null,
      bmcIp: '10.1.0.1',
    },
    supervision: {
      lastProbe: maintenance.since,
      latched: false,
      probes: [],
      config: {
        groups: [],
        probes: [],
        gate: false,
        driftCheck: { value: false, group: null, overrides: [] },
        onFail: null,
        sshUser: { value: 'bluebanquise', group: null, overrides: [] },
      },
      maintenance,
    },
    events: [],
    store: { notes: [], claim: null, logbook: [] },
    reads: { supervision: read, events: read, config: read, inventory: read, store: read },
  };
}

const SOURCES: readonly SourceId[] = [
  'supervision',
  'operation',
  'slurm',
  'alertmanager',
  'prometheus',
  'loki',
];

/** A source that answered at `asOf`, every 30 s. */
const freshTile = (asOf: number): SourceTile => ({
  text: '',
  asOf,
  refresh: 30,
  failure: null,
});

/** A snapshot at NOW of the hosts `over` gives, every source fresh, nothing else in it. */
export function makeSnapshot(over: Partial<Snapshot> = {}): Snapshot {
  const now = over.now ?? NOW;
  return {
    now,
    hosts: [],
    otherPasses: new Map(),
    inventory: [],
    sources: Object.fromEntries(SOURCES.map((id) => [id, freshTile(now)])) as Record<
      SourceId,
      SourceTile
    >,
    reads: readsAt(now),
    bbui: null,
    auditCut: false,
    alerts: [],
    ruleAlerts: [],
    unreached: [],
    silences: [],
    jobs: { running: [], pending: [] },
    jobCounts: { running: 0, pending: 0 },
    events: [],
    actions: [],
    notifications: [],
    board: makeBoard(),
    ...over,
  };
}

/** What a board holds, with records where the model has maps. */
export interface BoardParts {
  revision?: number;
  claims?: Claim[];
  plans?: Board['plans'];
  me?: Board['me'];
  lastUpdates?: Record<string, BoardEntry>;
  back?: Board['back'];
  sinceLastVisit?: Board['sinceLastVisit'];
  firstSeen?: Record<string, number>;
}

/** A board by hand, its claims indexed by host as the normalizer does. jdoe, with no visit. */
export function makeBoard(parts: BoardParts = {}): Board {
  const claims = parts.claims ?? [];
  const claimByHost = new Map<string, Claim>();
  for (const c of claims) for (const name of c.hosts) claimByHost.set(name, c);
  return {
    revision: parts.revision ?? 1,
    claims,
    claimByHost,
    plans: parts.plans ?? [],
    me: parts.me ?? { user: 'jdoe', lastVisit: null },
    lastUpdates: new Map(Object.entries(parts.lastUpdates ?? {})),
    back: parts.back ?? [],
    sinceLastVisit: parts.sinceLastVisit ?? { notes: 0, maintenances: 0 },
    firstSeen: new Map(Object.entries(parts.firstSeen ?? {})),
  };
}

/**
 * An item by hand: by default c001's Kernel errors, detected an hour before NOW. Each of its hosts
 * gets the item's cause as its signal, at its start (a stand-in when the start is one), unless
 * `over` gives the signals.
 */
export function makeItem(over: Partial<Item> = {}): Item {
  const hosts = over.hosts ?? ['c001'];
  const cause = over.cause ?? 'check:ssh_check_dmesg_errors';
  const start = over.start ?? NOW - HOUR;
  const startIsFallback = over.startIsFallback ?? false;
  const signal = (host: string): Signal => ({
    host,
    cause,
    label: 'Kernel errors (dmesg)',
    publicLabel: 'Kernel errors (dmesg)',
    also: 'Kernel errors',
    chip: 'Error',
    rank: 1,
    at: start,
    atIsFallback: startIsFallback,
    since: startIsFallback ? null : start,
    silencedUntil: null,
    summary: null,
    hostDown: false,
  });
  return {
    cause,
    kind: 'issue',
    title: 'Kernel errors (dmesg)',
    publicTitle: 'Kernel errors (dmesg)',
    chip: 'Error',
    rank: 1,
    hosts,
    racks: [],
    start,
    startIsFallback,
    signals: new Map(hosts.map((h) => [h, signal(h)])),
    also: [],
    silencedUntil: null,
    maintenance: null,
    ...over,
  };
}
