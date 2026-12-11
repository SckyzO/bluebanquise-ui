// The simulated cluster: a mutable world, its clock and scheduler, and the baseline it starts
// from. Time is world time, in ms since 1970: nothing here reads the real clock or Math.random.
import type { ActionJob, ClusterEvent, InventoryHost, PowerState } from '../data/model';
import { GROUPS, INVENTORY, type Group } from './inventory';
import { hex, int, mulberry32, type Rng } from './rng';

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
  /** Ids of the running jobs on the node. */
  jobs: number[];
  drain: boolean;
  /** Down and not responding. */
  down: boolean;
  /** As Slurm stores it: `[<user>] <reason>` for a drain asked by a user. */
  reason: string;
}

export interface SimHost {
  inv: InventoryHost;
  group: Group;
  sup: {
    /** False until the first probe pass. */
    probed: boolean;
    /** End of the last probe pass. */
    last: number;
    /** Probes that failed in the last pass, with their output. */
    failed: Record<string, string>;
    /** An error not acknowledged yet. */
    latched: boolean;
    maintenance: Maintenance | null;
  };
  /** `detail` says why the BMC did not answer. */
  power: { state: PowerState; detail: string };
  /** null for a host that is not a Slurm node. */
  slurm: SlurmNode | null;
}

interface SimJob {
  id: number;
  name: string;
  user: string;
  account: string;
  partition: string;
  nodes: string[];
  cpus: number;
  start: number;
  submit: number;
  /** Never ended by the scheduler: the job a scenario follows. */
  pinned: boolean;
}

interface PendingJob {
  id: number;
  name: string;
  user: string;
  account: string;
  partition: string;
  cpus: number;
  submit: number;
  /** Why it waits: Priority, Resources, Requeued… */
  reason: string;
}

interface Timer {
  at: number;
  seq: number;
  run: (w: World) => void;
}

/** A pack worker reads its data every `refresh` seconds; `asOf` is the last read. */
interface PackRead {
  version: string;
  refresh: number;
  asOf: number;
}

export interface World {
  /** World clock, ms since 1970. */
  now: number;
  rand: Rng;
  /** Memory caps: a demo left running for hours stays bounded. */
  caps: { logs: number; events: number; actions: number; console: number; notifications: number };
  /** In inventory order. */
  hosts: SimHost[];
  byName: Map<string, SimHost>;
  /** Supervision probes each host every `refresh` seconds, so it has no global read time. */
  packs: { supervision: Omit<PackRead, 'asOf'>; operation: PackRead; slurm: PackRead };
  running: Map<number, SimJob>;
  /** Head of the queue first. */
  pending: PendingJob[];
  /** Newest first. */
  events: ClusterEvent[];
  /** Newest first. */
  actions: ActionJob[];
  nextEvent: number;
  /** Due last first: the next timer is at the end. */
  timers: Timer[];
  nextTimer: number;
}

// ─── Clock and scheduler ─────────────────────────────────────────────────────────

/** Runs `run` when the world clock reaches now + delayMs; timers due at once run in call order. */
export function after(w: World, delayMs: number, run: (w: World) => void): void {
  if (!(delayMs >= 0)) throw new RangeError(`A delay is 0 ms or more, not ${delayMs}`);
  const timer = { at: w.now + delayMs, seq: w.nextTimer++, run };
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

// The steps of a tick, run in this order after the scheduler. The order is part of the seed: a
// step draws its random numbers after the steps before it.
const STEPS: readonly ((w: World, now: number) => void)[] = [];

/** One tick of the simulation, once a second: due timers first, then every step. */
export function tick(w: World, now: number): void {
  advance(w, now);
  for (const step of STEPS) step(w, w.now);
}

// ─── Baseline ────────────────────────────────────────────────────────────────────

const HOUR = 3600e3;
const MINUTE = 60e3;

function host(w: World, name: string): SimHost {
  const h = w.byName.get(name);
  if (h === undefined) throw new Error(`${name} is not in the inventory`);
  return h;
}

function pushEvent(w: World, event: Omit<ClusterEvent, 'id'>): void {
  w.events.unshift({ id: w.nextEvent++, ...event });
  if (w.events.length > w.caps.events) w.events.length = w.caps.events;
}

const supervisionEvent = (
  host: string,
  kind: ClusterEvent['kind'],
  text: string,
  user: string,
  ts: number
): Omit<ClusterEvent, 'id'> => ({ ts, host, src: 'supervision', kind, text, user });

// The probe passes fail on these probes since `since`: the error is latched.
function latch(w: World, name: string, failed: Record<string, string>, since: number): void {
  const h = host(w, name);
  h.sup.failed = failed;
  h.sup.latched = true;
  const text = `failed: ${Object.keys(failed).join(', ')}`;
  pushEvent(w, supervisionEvent(name, 'Error', text, 'supervision', since));
}

function drain(w: World, name: string, reason: string): void {
  Object.assign(host(w, name).slurm!, { drain: true, reason });
}

function maintenance(w: World, name: string, reason: string, by: string, since: number): void {
  host(w, name).sup.maintenance = { since, by, reason };
  pushEvent(w, supervisionEvent(name, 'MaintenanceStart', reason, by, since));
}

function doneJob(
  w: World,
  pack: ActionJob['pack'],
  action: string,
  hosts: string[],
  by: string,
  started: number,
  reason = ''
): ActionJob {
  const results = Object.fromEntries(hosts.map((h) => [h, { ok: true, detail: action }]));
  const id = hex(w.rand, 6);
  return {
    id,
    pack,
    action,
    hosts,
    by,
    reason,
    state: 'success',
    started,
    ended: started + 4000,
    done: hosts.length,
    results,
  };
}

// Every state and color is visible from the start: errors, maintenance, drains, a host off.
function baseline(w: World, now: number): void {
  const dmesg = 'ssh_check_dmesg_errors';
  latch(
    w,
    'c017',
    {
      [dmesg]:
        'EXT4-fs error (device nvme0n1p3): ext4_find_entry:1455: inode #131074: comm slurmstepd: reading directory lblock 0',
    },
    now - 3 * HOUR
  );
  drain(w, 'c017', `supervision: ${dmesg}`);
  pushEvent(
    w,
    supervisionEvent(
      'c017',
      'Action',
      `on_fail: scontrol update nodename=c017 state=drain reason="supervision: ${dmesg}" → exit 0`,
      'supervision',
      now - 3 * HOUR + 2000
    )
  );

  latch(
    w,
    'io07',
    {
      ssh_check_disk_smart:
        '/dev/sdk: SMART overall-health FAILED · 8 currently unreadable (pending) sectors',
    },
    now - 52 * MINUTE
  );

  latch(
    w,
    'c145',
    { ssh_check_services: 'slurmd inactive (failed) · sshd active' },
    now - 41 * MINUTE
  );
  Object.assign(host(w, 'c145').slurm!, { down: true, reason: 'Not responding' });

  host(w, 'c330').power = { state: 'bmc', detail: 'Redfish timeout after 10 s' };
  latch(
    w,
    'c330',
    { check_bmc: `Redfish: no answer from c330-bmc (${host(w, 'c330').inv.bmcIp}) after 10 s` },
    now - 2.2 * HOUR
  );

  for (const name of ['c211', 'c212']) {
    maintenance(w, name, 'DIMM B2 swap', 'jdoe', now - 2 * HOUR);
    drain(w, name, '[jdoe] DIMM B2 swap');
  }
  host(w, 'c212').power = { state: 'off', detail: '' };

  maintenance(w, 'g013', 'GPU firmware update', 'mlefevre', now - 5 * HOUR);
  drain(w, 'g013', '[mlefevre] GPU firmware update');
  pushEvent(
    w,
    supervisionEvent(
      'g013',
      'Note',
      'Firmware 96.00.AF staged, waiting for vendor ack',
      'mlefevre',
      now - 4 * HOUR
    )
  );

  drain(w, 'c098', '[mlefevre] IB link flapping, investigating');

  // g042 runs the long training job a scenario follows.
  const g042 = host(w, 'g042').slurm!;
  const start = now - 5.3 * HOUR;
  w.running.set(48107, {
    id: 48107,
    name: 'train_llm',
    user: 'cnguyen',
    account: 'ai-lab',
    partition: 'gpu',
    nodes: ['g042'],
    cpus: g042.cpus,
    start,
    submit: start - 90e3,
    pinned: true,
  });
  g042.alloc = g042.cpus;
  g042.jobs.push(48107);

  // Just added to the inventory, never probed.
  for (const name of ['c301', 'c302', 'c303']) host(w, name).sup.probed = false;

  w.actions.push(
    doneJob(w, 'operation', 'power off', ['c212'], 'jdoe', now - 2 * HOUR + 90e3),
    doneJob(w, 'slurm', 'drain', ['c211', 'c212'], 'jdoe', now - 2 * HOUR - MINUTE, 'DIMM B2 swap'),
    doneJob(w, 'supervision', 'probe', ['g013'], 'mlefevre', now - 4.5 * HOUR)
  );
  w.events.sort((a, b) => b.ts - a.ts);
}

// ─── Creation ────────────────────────────────────────────────────────────────────

// A pack worker: reads its data, then again `refresh` seconds later.
function reader(pack: 'operation' | 'slurm') {
  const read = (w: World) => {
    w.packs[pack].asOf = w.now;
    after(w, w.packs[pack].refresh * 1000, read);
  };
  return read;
}

/** A new world at `now`: the inventory in the baseline state. The same seed gives the same world. */
export function createWorld(now: number, seed = 20261211): World {
  const rand = mulberry32(seed);
  const groups = new Map(GROUPS.map((g) => [g.id, g]));
  const hosts = INVENTORY.map((inv): SimHost => {
    const group = groups.get(inv.group)!;
    return {
      inv,
      group,
      sup: {
        probed: true,
        last: now - int(rand, 20, 1700) * 1000,
        failed: {},
        latched: false,
        maintenance: null,
      },
      power: { state: 'on', detail: '' },
      slurm:
        group.partition === null
          ? null
          : {
              cpus: group.cpus,
              alloc: 0,
              jobs: [],
              drain: false,
              down: false,
              reason: '',
            },
    };
  });
  const w: World = {
    now,
    rand,
    caps: { logs: 2000, events: 400, actions: 60, console: 400, notifications: 40 },
    hosts,
    byName: new Map(hosts.map((h) => [h.inv.name, h])),
    // Refresh periods are the pack defaults (bluebanquise_<pack>/defaults/main.yml); the
    // baseline Operation and Slurm data is a little old.
    packs: {
      supervision: { version: '1.1.0', refresh: 1800 },
      operation: { version: '1.0.0', refresh: 60, asOf: now - 21_000 },
      slurm: { version: '1.0.0', refresh: 30, asOf: now - 9_000 },
    },
    running: new Map(),
    pending: [],
    events: [],
    actions: [],
    nextEvent: 1,
    timers: [],
    nextTimer: 0,
  };
  baseline(w, now);
  for (const pack of ['operation', 'slurm'] as const) {
    const p = w.packs[pack];
    after(w, p.asOf + p.refresh * 1000 - now, reader(pack));
  }
  return w;
}
