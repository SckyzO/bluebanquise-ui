// The simulated cluster: a mutable world, its clock and scheduler, and its tick. Time is world
// time, in ms since 1970: nothing here reads the real clock or Math.random.
import type { ActionJob, ClusterEvent, InventoryHost, PowerState } from '../data/model';
import type { StoreClaim } from '../store/claims';
import type { StoreEntry } from '../store/entries';
import { pastAlerts } from './alertsDay';
import type { SimSilenceLink } from './bbui';
import { groupsOf, mergeChecks, passOf, type SimProbe } from './checks';
import type { Group } from './inventory';
import { backfillMetrics, createMetricStore, hash, type MetricStore } from './metrics';
import type { SimPlan } from './planner';
import { int, mulberry32, type Rng } from './rng';
import { siteOf, type ClusterSize, type Site } from './site';

/** Supervision maintenance of a host. */
interface Maintenance {
  since: number;
  by: string;
  reason: string;
}

export interface SlurmNode {
  cpus: number;
  /** CPUs allocated to jobs. */
  alloc: number;
  /** GPUs of the node: 0 on a CPU node. */
  gpus: number;
  /** GPUs allocated to jobs, derived from `alloc` (see `syncGpus` in slurm.ts). */
  gpuAlloc: number;
  /** Ids of the running jobs on the node. */
  jobs: number[];
  drain: boolean;
  /** Down and not responding. */
  down: boolean;
  /** When the slurmd registers after the last resume, ms since 1970; null with no resume. */
  registersAt: number | null;
  /** As Slurm stores it: `[<user>] <reason>` for a drain asked by a user. */
  reason: string;
  /** When the reason was set, ms since 1970; null with no reason. */
  reasonAt: number | null;
}

export interface SimHost {
  inv: InventoryHost;
  group: Group;
  /** The checks its inventory groups give it, and what a probe pass runs of them. */
  checks: { merged: ReturnType<typeof mergeChecks>; probes: SimProbe[] };
  /** Probes that fail on this host until it is repaired, with their output. */
  faults: Record<string, string>;
  sup: {
    /** False until the first probe pass. */
    probed: boolean;
    /** End of the last probe pass. */
    last: number;
    /** Probes that failed in the last pass, with their output. */
    failed: Record<string, string>;
    /** Probes that could not check anything in the last pass, with why. */
    notChecked: Record<string, string>;
    /** What those found in the last pass that could check them; one that never was is not there. */
    lastChecked: Record<string, { error: boolean; at: number }>;
    /** An error not acknowledged yet. */
    latched: boolean;
    maintenance: Maintenance | null;
  };
  /** The conman log of the host, at most `caps.console` lines, the oldest first. */
  console: string[];
  /** Bytes of the console log before `console`: the lines the cap has dropped, line feeds included. */
  consoleDropped: number;
  /** The inode of the console log: another one in a world made later, whose log starts again. */
  consoleInode: number;
  /** When the last boot of the host ended, ms since 1970. */
  upAt: number;
  /** The last Xid of each GPU, 0 for none: one per GPU, empty on a host with no GPU. */
  xid: number[];
  /**
   * Degrees a scenario heats GPU 2 of the host by: it runs that much hotter than at full load,
   * whatever its jobs. The host's own sensors follow its load alone.
   */
  heat: number;
  /**
   * Since when the host has been out of memory, whatever its jobs take, ms since 1970; null while
   * it has room.
   */
  outOfMemorySince: number | null;
  /**
   * The power as the BMC tells it; `detail` says why the BMC did not answer. `lost`: the host has
   * no power at all, its BMC with it, as in a rack that lost its power. No BMC can tell it, so
   * `state` says only that the BMC does not answer; the host runs nothing (`powered`).
   */
  power: { state: PowerState; detail: string; lost?: boolean };
  /** null for a host that is not a Slurm node. */
  slurm: SlurmNode | null;
}

export interface SimJob {
  id: number;
  name: string;
  user: string;
  account: string;
  partition: 'cpu' | 'gpu';
  nodes: string[];
  /** Total CPUs of the job: `per` on each node. */
  cpus: number;
  /** CPUs the job takes on each of its nodes. */
  per: number;
  /** As its request asked (`PendingJob`): it goes back in the queue with the same one. */
  shared: boolean;
  start: number;
  submit: number;
  /** Never ended by the scheduler: the job a scenario follows. */
  pinned: boolean;
}

export interface PendingJob {
  id: number;
  name: string;
  user: string;
  account: string;
  partition: 'cpu' | 'gpu';
  nodeCount: number;
  /** CPUs wanted on each node. */
  perNode: number;
  /** A job on one node that may share it with others, rather than take it whole. */
  shared: boolean;
  submit: number;
  /** Why it waits: Priority, Resources… */
  reason: string;
  /** Slurm's begin time, for a job back in the queue: it does not start before. */
  beginAt?: number;
}

/**
 * An alert Prometheus holds. A `derived` one follows the hosts (computeAlerts adds and drops it);
 * the others are the rules of the baseline: they stay, a pending one fires at `fireAt`.
 */
export interface SimAlert {
  name: string;
  severity: 'critical' | 'warning' | 'info';
  host: string | null;
  rack?: string;
  summary: string;
  /** When it became active (pending) or fired. */
  since: number;
  state: 'pending' | 'firing';
  fireAt?: number;
  derived: boolean;
}

/** An alert that fired and ended. `key` is its name and its host. */
export interface EndedAlert {
  key: string;
  severity: SimAlert['severity'];
  since: number;
  endedAt: number;
}

/**
 * An Alertmanager silence; expired ones are kept for a while, as Alertmanager does. `hosts` is one
 * host or a list (data/silences.ts `hostMatcher`); a missing matcher matches any.
 */
export interface SimSilence {
  id: string;
  matchers: { alertname?: string; hosts?: string[] };
  createdBy: string;
  comment: string;
  startsAt: number;
  endsAt: number;
  updatedAt: number;
}

/** A line of a host's journal, as Loki holds it. */
export interface SimLog {
  ts: number;
  host: string;
  unit: string;
  level: 'info' | 'warning' | 'error';
  text: string;
}

/** An event of the world; the wire gives each host's events their own numbering. */
type SimEvent = Omit<ClusterEvent, 'id'> & { id: number };

interface Timer {
  at: number;
  run: (w: World) => void;
}

/** A pack worker reads its data every `refresh` seconds; `asOf` is the last read. */
interface PackRead {
  version: string;
  refresh: number;
  asOf: number;
  /** The worker is stuck: it keeps its schedule but reads nothing, so `asOf` ages. */
  frozen: boolean;
}

/** A job of the world. The message of its pack is written with the wire format (serialize/jobs.ts). */
export type SimAction = Omit<ActionJob, 'message'>;

export interface World {
  /** World clock, ms since 1970. */
  now: number;
  /** The world clock when the run started: what comes before has no recorded history. */
  runStart: number;
  rand: Rng;
  /** The seed the world was made from. */
  seed: number;
  /** The cluster it simulates: its inventory, its partitions, its checks, its load. */
  site: Site;
  /** Memory caps: a demo left running for hours stays bounded. */
  caps: {
    logs: number;
    events: number;
    actions: number;
    console: number;
    notifications: number;
    store: number;
  };
  /** In inventory order. */
  hosts: SimHost[];
  byName: Map<string, SimHost>;
  /** Supervision probes each host every `refresh` seconds, so it has no global read time. */
  packs: { supervision: Omit<PackRead, 'asOf' | 'frozen'>; operation: PackRead; slurm: PackRead };
  running: Map<number, SimJob>;
  /** Head of the queue first. */
  pending: PendingJob[];
  /** Id of the next job submitted. */
  nextJob: number;
  /** Supervision events, newest first. */
  events: SimEvent[];
  /** Newest first. */
  actions: SimAction[];
  /** The AUDIT lines the pack APIs print to the journal, newest first. */
  journal: { ts: number; pack: ActionJob['pack']; line: string }[];
  nextEvent: number;
  alerts: SimAlert[];
  /** Those of the last 24 hours, the first to end first. */
  endedAlerts: EndedAlert[];
  silences: SimSilence[];
  /**
   * BBUI's store: its one list of entries, the journal, newest first, at most `caps.store`; the
   * claims, in the order they were taken, a host in one at most; the last visit of each user; the
   * first-seen times, by `<host>|<cause>`, with when a UI last sent each; the plans, in the order
   * they were made, every one kept: the entries cap drops a plan's old entries, never the plan; the
   * silence links, each kept until the worker expires its silence or finds it ended.
   */
  bbui: {
    entries: StoreEntry[];
    claims: StoreClaim[];
    lastVisit: Map<string, number>;
    firstSeen: Map<string, { at: number; lastSent: number }>;
    plans: SimPlan[];
    silenceLinks: SimSilenceLink[];
    /** The number of the next id, whatever its prefix. */
    nextId: number;
    /** Goes up with every write. */
    revision: number;
  };
  /** Loki, at most `caps.logs` lines, the oldest first. */
  logs: SimLog[];
  /** The series Prometheus holds: bounded rings, see metrics.ts. */
  metrics: MetricStore;
  /**
   * When Prometheus was stopped, null while it answers. Stopped, it answers no question: not those of
   * the pages, nor those of the probes. The alerts go on as they were.
   */
  prometheusDownAt: number | null;
  /** Its stops of the last day that are over, the oldest first: it has no sample of them. */
  prometheusStops: { from: number; to: number }[];
  /** Due last first: the next timer is at the end. */
  timers: Timer[];
}

// ─── Clock and scheduler ─────────────────────────────────────────────────────────

/** Runs `run` when the world clock reaches now + delayMs; timers due at once run in call order. */
export function after(w: World, delayMs: number, run: (w: World) => void): void {
  if (!(delayMs >= 0)) throw new RangeError(`A delay is 0 ms or more, not ${delayMs}`);
  const timer = { at: w.now + delayMs, run };
  let lo = 0;
  let hi = w.timers.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (w.timers[mid].at > timer.at) lo = mid + 1;
    else hi = mid;
  }
  w.timers.splice(lo, 0, timer);
}

/** When the next timer is due, or null when none is waiting. */
export function nextDue(w: World): number | null {
  return w.timers.at(-1)?.at ?? null;
}

/**
 * Runs every timer due by `now` in due order, the clock set to its due time, then sets the clock
 * to `now`. The clock never goes back.
 */
export function advance(w: World, now: number): void {
  for (let next = w.timers.at(-1); next !== undefined && next.at <= now; next = w.timers.at(-1)) {
    w.timers.pop();
    w.now = Math.max(w.now, next.at);
    next.run(w);
  }
  w.now = Math.max(w.now, now);
}

/** One step of a tick. */
export type Step = (w: World, now: number) => void;

/**
 * One tick of the simulation, once a second: due timers first, then every step in order. The order
 * is part of the seed: a step draws its random numbers after the steps before it. The steps are
 * listed in steps.ts, which this module does not import.
 */
export function tick(w: World, now: number, steps: readonly Step[]): void {
  advance(w, now);
  for (const step of steps) step(w, w.now);
}

// ─── Access ──────────────────────────────────────────────────────────────────────

/** The host of that name; throws for a host the inventory does not have. */
export function host(w: World, name: string): SimHost {
  const h = w.byName.get(name);
  if (h === undefined) throw new Error(`${name} is not in the inventory`);
  return h;
}

/** Adds an event, newest first, within the events cap. */
export function pushEvent(w: World, event: Omit<ClusterEvent, 'id'>): void {
  w.events.unshift({ id: w.nextEvent++, ...event });
  if (w.events.length > w.caps.events) w.events.length = w.caps.events;
}

/** Adds a line to the journal, newest first, within the events cap. */
export function pushJournal(w: World, pack: ActionJob['pack'], line: string): void {
  w.journal.unshift({ ts: w.now, pack, line });
  if (w.journal.length > w.caps.events) w.journal.length = w.caps.events;
}

// ─── Creation ────────────────────────────────────────────────────────────────────

// A pack worker: reads its data, then again `refresh` seconds later.
function reader(pack: 'operation' | 'slurm') {
  const read = (w: World) => {
    if (!w.packs[pack].frozen) w.packs[pack].asOf = w.now;
    after(w, w.packs[pack].refresh * 1000, read);
  };
  return read;
}

/** Sticks or frees the Operation worker: a stuck one reads nothing, a freed one reads at once. */
export function freezeOperation(w: World, frozen: boolean): void {
  const p = w.packs.operation;
  if (p.frozen && !frozen) p.asOf = w.now;
  p.frozen = frozen;
}

/** Stops Prometheus, or starts it again. */
export function stopPrometheus(w: World, down: boolean): void {
  if ((w.prometheusDownAt !== null) === down) return;
  if (w.prometheusDownAt !== null) {
    w.prometheusStops = [
      ...w.prometheusStops.filter(({ to }) => to > w.now - 24 * 3_600_000),
      { from: w.prometheusDownAt, to: w.now },
    ];
  }
  w.prometheusDownAt = down ? w.now : null;
}

export const DEFAULT_SEED = 20261211;

/**
 * A new world at `now`: the inventory of its size in the baseline state. The same seed and the same
 * size give the same world.
 */
export function createWorld(now: number, seed = DEFAULT_SEED, size: ClusterSize = 'medium'): World {
  const rand = mulberry32(seed);
  const site = siteOf(size);
  const groups = new Map(site.groups.map((g) => [g.id, g]));
  // The start's UTC day: a world made again on the same day keeps every boot time.
  const day = Math.floor(now / 86_400_000) * 86_400_000;
  const hosts = site.inventory.map((inv, i): SimHost => {
    const group = groups.get(inv.group)!;
    const merged = mergeChecks(site.checks, groupsOf(inv));
    return {
      inv,
      group,
      checks: { merged, probes: passOf(merged) },
      faults: {},
      sup: {
        probed: true,
        last: now - int(rand, 20, 1700) * 1000,
        failed: {},
        notChecked: {},
        lastChecked: {},
        latched: false,
        maintenance: null,
      },
      console: [],
      consoleDropped: 0,
      consoleInode: Math.floor(now / 1000),
      upAt:
        day -
        (1 + Math.floor(hash(i, 13, 0) * 29)) * 86_400_000 -
        Math.floor(hash(i, 14, 0) * 86_400) * 1000,
      xid: new Array<number>(group.gpus).fill(0),
      heat: 0,
      outOfMemorySince: null,
      power: { state: 'on', detail: '' },
      slurm:
        group.partition === null
          ? null
          : {
              cpus: group.cpus,
              alloc: 0,
              gpus: group.gpus,
              gpuAlloc: 0,
              jobs: [],
              drain: false,
              down: false,
              registersAt: null,
              reason: '',
              reasonAt: null,
            },
    };
  });
  const w: World = {
    now,
    runStart: now,
    rand,
    seed,
    site,
    caps: { logs: 2000, events: 400, actions: 60, console: 400, notifications: 40, store: 500 },
    hosts,
    byName: new Map(hosts.map((h) => [h.inv.name, h])),
    // Refresh periods are the pack defaults (bluebanquise_<pack>/defaults/main.yml); the
    // baseline Operation and Slurm data is a little old.
    packs: {
      supervision: { version: '1.1.0', refresh: 1800 },
      operation: { version: '1.0.0', refresh: 60, asOf: now - 21_000, frozen: false },
      slurm: { version: '1.0.0', refresh: 30, asOf: now - 9_000, frozen: false },
    },
    running: new Map(),
    pending: [],
    nextJob: 48108,
    events: [],
    actions: [],
    journal: [],
    nextEvent: 1,
    alerts: [],
    endedAlerts: [],
    silences: [],
    logs: [],
    bbui: {
      entries: [],
      claims: [],
      lastVisit: new Map(),
      firstSeen: new Map(),
      plans: [],
      silenceLinks: [],
      nextId: 1,
      revision: 0,
    },
    metrics: createMetricStore(hosts),
    prometheusDownAt: null,
    prometheusStops: [],
    timers: [],
  };
  site.baseline(w, now);
  backfillMetrics(w);
  w.endedAlerts = pastAlerts(w);
  for (const pack of ['operation', 'slurm'] as const) {
    const p = w.packs[pack];
    after(w, p.asOf + p.refresh * 1000 - now, reader(pack));
  }
  return w;
}
