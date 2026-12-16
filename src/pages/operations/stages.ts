// The stages of the Now tab (spec §4, §5): each item Detected, Taken or In maintenance by its
// claims, and the returns of Back today; for each row, who is on it, its last update and the action
// it offers; and the four counters above the table. A stage comes from the state, never a click.
import type { OperationsConfig } from '../../config';
import { actionName } from '../../data/actionNames';
import { eventLabel } from '../../data/journalKinds';
import type {
  Alert,
  Board,
  BoardEntry,
  ClusterEvent,
  Host,
  HostDetail,
  Snapshot,
} from '../../data/model';
import { fold } from '../../data/nodeset';
import {
  isStale,
  productionSteps,
  slurmReasonParts,
  type ProductionStep,
  type StepId,
} from '../../data/production';
import { formatDuration, noUpdateFor } from './age';
import { actionOf, byDefaultOrder, byHolders } from './rows';
import type { BackRow, Item, Stage } from './types';

const MINUTE = 60_000;

/** A person on a row: by their claims, or, on Back today, who brought the nodes back. */
export interface Holder {
  user: string;
  count: number;
  /** Their nodes in the row, in inventory order. */
  hosts: string[];
  /** The user is the one reading. */
  mine: boolean;
}

export interface Who {
  /** Most nodes first, then by name: "jdoe, on 21 of 32 nodes". */
  holders: Holder[];
  /** The row's nodes. */
  total: number;
  /** I claim a node of it. Never on Back today: nobody claims a node back in production. */
  mine: boolean;
  /** A maintenance nobody claims: who started it. null otherwise, and while its detail is unread. */
  startedBy: string | null;
}

export type LastUpdate =
  | {
      kind: 'entry';
      at: number;
      by: string;
      entryKind: BoardEntry['kind'] | 'drain';
      /**
       * The event in words, never free text: "Took it", "Power reset", "Drain"; null for a note or
       * a logbook entry.
       */
      label: string | null;
      /** What was written: null for a viewer, and when nothing was. */
      text: string | null;
    }
  /** One node in maintenance: its first step not done, by the step's name; no name for a viewer. */
  | { kind: 'step'; step: number; total: number; text: string | null }
  /** Several nodes in maintenance: "2 of 4 ready to finish". */
  | { kind: 'ready'; ready: number; total: number }
  /** Back today: how long the nodes were out; null when the entry does not say. */
  | { kind: 'out'; ms: number | null };

export interface Row {
  /** The item's key, or `back:<entry id>`; `#<person>` or `#<rack>` once split (rows.ts). */
  key: string;
  stage: Stage;
  item: Item | null;
  back: BackRow | null;
  hosts: string[];
  /**
   * Detected and Taken: the item's start; maintenance: its since; Back: its time. An item whose
   * `startIsFallback` has no age to show: its start is the snapshot's time.
   */
  at: number;
  who: Who;
  lastUpdate: LastUpdate | null;
  /** Taken only: how long nobody wrote about it, once past `noUpdateMin`. */
  noUpdateFor: number | null;
  /** In maintenance: its nodes ready to finish, steps 1 and 2 of the way back done. */
  ready: number;
  /** With ?since=visit: an issue started after the visit. */
  isNew: boolean;
  action: 'take' | 'takeOver' | 'finish' | null;
}

export interface Counter {
  label: string;
  /** Detected, Taken and In maintenance count items; Back today its rows. */
  count: number;
  /** The line under the count: `PipelineStages.amount`. */
  line: string;
}

export interface Stages {
  /** In the default order. */
  rows: Row[];
  counters: Record<Stage, Counter>;
}

export interface StagesInput {
  items: readonly Item[];
  back: readonly BackRow[];
  board: Board;
  snapshot: Snapshot;
  /** The details of the nodes in maintenance: their steps back. */
  details: ReadonlyMap<string, HostDetail>;
  config: OperationsConfig;
  /** Where Back today starts: midnight in the Times zone, or the last visit. */
  window: { kind: 'today' | 'visit'; from: number };
  /** An operator or an admin: a viewer reads no free text. */
  canRead: boolean;
}

// Step 1 has no action of its own; the others go by their action's one name.
const STEP_NAMES: Record<StepId, string> = {
  record: 'Write down what was done',
  probe: actionName('supervision', 'probe'),
  ack: actionName('supervision', 'acknowledge'),
  endMaint: actionName('supervision', 'maintenance stop'),
  resume: actionName('slurm', 'resume'),
};

const DRAIN = actionName('slurm', 'drain');

// on_fail drains a node as the pack, `[supervision] dmesg`: no person wrote it.
const PACK_AUTHOR = 'supervision';

const nodes = (n: number) => `${n} ${n === 1 ? 'node' : 'nodes'}`;

/** What the rows read of the snapshot, indexed once. */
interface Reads {
  hosts: ReadonlyMap<string, Host>;
  sources: Snapshot['sources'];
  /** Of the nodes in maintenance only: what their steps read. */
  alerts: Map<string, Alert[]>;
  events: Map<string, ClusterEvent[]>;
}

function readsOf(snapshot: Snapshot, items: readonly Item[]): Reads {
  const inMaintenance = new Set(
    items.filter((i) => i.kind === 'maintenance').flatMap((i) => i.hosts)
  );
  const alerts = new Map<string, Alert[]>();
  const events = new Map<string, ClusterEvent[]>();
  const add = <T>(map: Map<string, T[]>, host: string | null, value: T) => {
    if (host === null || !inMaintenance.has(host)) return;
    const list = map.get(host);
    if (list === undefined) map.set(host, [value]);
    else list.push(value);
  };
  for (const a of snapshot.alerts) add(alerts, a.host, a);
  for (const e of snapshot.events) add(events, e.host, e);
  return {
    hosts: new Map(snapshot.hosts.map((h) => [h.name, h])),
    sources: snapshot.sources,
    alerts,
    events,
  };
}

/** A node's steps back to production; null until its detail is read. */
function stepsOf(name: string, details: StagesInput['details'], r: Reads): ProductionStep[] | null {
  const detail = details.get(name);
  const host = r.hosts.get(name);
  if (detail === undefined || host === undefined) return null;
  return productionSteps({
    detail: { ...detail, host },
    alerts: r.alerts.get(name) ?? [],
    events: r.events.get(name) ?? [],
    sources: r.sources,
  });
}

/** Steps 1 and 2 done: a record written, then every probe passing, so only actions are left. */
const isReady = (steps: ProductionStep[] | null) =>
  steps !== null && steps[0]?.state === 'done' && steps[1]?.state === 'done';

function whoOf(item: Item, board: Board): Who {
  const held = new Map<string, string[]>();
  for (const name of item.hosts) {
    const claim = board.claimByHost.get(name);
    if (claim === undefined) continue;
    const hosts = held.get(claim.by);
    if (hosts === undefined) held.set(claim.by, [name]);
    else hosts.push(name);
  }
  const holders = [...held]
    .map(([user, hosts]) => ({ user, count: hosts.length, hosts, mine: user === board.me.user }))
    .sort(byHolders);
  // A maintenance whose detail is not read yet has no author to name.
  const by = item.maintenance?.by ?? '';
  return {
    holders,
    total: item.hosts.length,
    mine: holders.some((h) => h.mine),
    startedBy: holders.length === 0 && by !== '' ? by : null,
  };
}

type EntryUpdate = Extract<LastUpdate, { kind: 'entry' }>;

/**
 * The newest of what the board last wrote on each node and of a drain a person set, never one
 * older than the item: that one is about something else. Now never reads the paged journal.
 */
function entryUpdate(item: Item, board: Board, r: Reads, canRead: boolean): EntryUpdate | null {
  let newest: EntryUpdate | null = null;
  const keep = (update: EntryUpdate) => {
    if (update.at >= item.start && (newest === null || update.at > newest.at)) newest = update;
  };
  for (const name of item.hosts) {
    const entry = board.lastUpdates.get(name);
    if (entry !== undefined) {
      keep({
        kind: 'entry',
        at: entry.at,
        by: entry.by,
        entryKind: entry.kind,
        label: eventLabel(entry.kind, entry.action),
        text: canRead ? entry.text || null : null,
      });
    }
    const host = r.hosts.get(name);
    if (
      host === undefined ||
      host.slurm !== 'drain' ||
      host.slurmReasonAt === null ||
      isStale({ detail: { host }, sources: r.sources }, 'slurm')
    ) {
      continue;
    }
    // The reason comes from the snapshot, not the store: the store's rule for viewers does not
    // reach it.
    const { by, reason } = slurmReasonParts(host.slurmReason);
    if (by === null || by === PACK_AUTHOR) continue;
    keep({
      kind: 'entry',
      at: host.slurmReasonAt,
      by,
      entryKind: 'drain',
      label: DRAIN,
      text: canRead ? reason || null : null,
    });
  }
  return newest;
}

function maintenanceRow(item: Item, input: StagesInput, r: Reads): Row {
  const who = whoOf(item, input.board);
  const steps = item.hosts.map((name) => stepsOf(name, input.details, r));
  const ready = steps.filter(isReady).length;
  let lastUpdate: LastUpdate | null = { kind: 'ready', ready, total: item.hosts.length };
  if (item.hosts.length === 1) {
    const only = steps[0];
    const next = only?.findIndex((s) => s.state !== 'done') ?? -1;
    lastUpdate =
      only === null || next < 0
        ? null
        : {
            kind: 'step',
            step: next + 1,
            total: only.length,
            text: input.canRead ? STEP_NAMES[only[next].id] : null,
          };
  }
  return {
    key: item.key,
    stage: 'maintenance',
    item,
    back: null,
    hosts: item.hosts,
    at: item.maintenance?.since ?? item.start,
    who,
    lastUpdate,
    noUpdateFor: null,
    ready,
    isNew: false,
    action: actionOf('maintenance', who, item.hosts.length === 1 && ready === 1),
  };
}

function issueRow(item: Item, input: StagesInput, r: Reads): Row {
  const { board, config, snapshot, window } = input;
  const who = whoOf(item, board);
  const stage = who.holders.length > 0 ? 'taken' : 'detected';
  const lastUpdate = entryUpdate(item, board, r, input.canRead);
  return {
    key: item.key,
    stage,
    item,
    back: null,
    hosts: item.hosts,
    at: item.start,
    who,
    lastUpdate,
    noUpdateFor:
      stage === 'taken' ? noUpdateFor(item, lastUpdate?.at ?? null, snapshot.now, config) : null,
    ready: 0,
    // As the band counts a new issue: a start no first-seen time has settled yet is no news.
    isNew: window.kind === 'visit' && !item.startIsFallback && item.start > window.from,
    action: actionOf(stage, who, false),
  };
}

function backRow(back: BackRow, board: Board): Row {
  const who: Who = {
    holders: [
      {
        user: back.by,
        count: back.hosts.length,
        hosts: back.hosts,
        mine: back.by === board.me.user,
      },
    ],
    total: back.hosts.length,
    mine: false,
    startedBy: null,
  };
  return {
    key: back.key,
    stage: 'back',
    item: null,
    back,
    hosts: back.hosts,
    at: back.at,
    who,
    lastUpdate: { kind: 'out', ms: back.outSince === null ? null : back.at - back.outSince },
    noUpdateFor: null,
    ready: 0,
    isNew: false,
    action: actionOf('back', who, false),
  };
}

/** The median time out of the returns that say when their nodes left; null with none. */
function medianOut(rows: readonly BackRow[]): number | null {
  const outs = rows
    .flatMap((r) => (r.outSince === null ? [] : [r.at - r.outSince]))
    .sort((a, b) => a - b);
  if (outs.length === 0) return null;
  const mid = Math.floor(outs.length / 2);
  return outs.length % 2 === 1 ? outs[mid] : (outs[mid - 1] + outs[mid]) / 2;
}

function countersOf(rows: readonly Row[], input: StagesInput): Record<Stage, Counter> {
  const of = (stage: Stage) => rows.filter((r) => r.stage === stage);
  const nodesOf = (list: readonly Row[]) => nodes(list.reduce((n, r) => n + r.hosts.length, 0));

  const detected = of('detected');
  // A start no first-seen time has settled is the snapshot's: no age, so never the oldest.
  let oldest: Row | null = null;
  for (const r of detected) {
    if (!r.item!.startIsFallback && (oldest === null || r.at < oldest.at)) oldest = r;
  }
  const taken = of('taken');
  const quiet = taken.filter((r) => r.noUpdateFor !== null).length;
  const maintenance = of('maintenance');
  const ready = maintenance.reduce((n, r) => n + r.ready, 0);
  const back = of('back');
  const median = medianOut(back.map((r) => r.back!));

  return {
    detected: {
      label: 'Detected',
      count: detected.length,
      line:
        oldest === null
          ? nodesOf(detected)
          : `${nodesOf(detected)}, oldest ${formatDuration(input.snapshot.now - oldest.at)} (${fold(oldest.hosts)})`,
    },
    taken: {
      label: 'Taken',
      count: taken.length,
      line:
        quiet > 0
          ? `${quiet} without news for ${formatDuration(input.config.noUpdateMin * MINUTE)}`
          : nodesOf(taken),
    },
    maintenance: {
      label: 'In maintenance',
      count: maintenance.length,
      line: ready > 0 ? `${nodesOf(maintenance)}, ${ready} ready to finish` : nodesOf(maintenance),
    },
    back: {
      label: input.window.kind === 'visit' ? 'Returned since your visit' : 'Back today',
      count: back.length,
      line: median === null ? nodesOf(back) : `median ${formatDuration(median)} out of production`,
    },
  };
}

/** The rows of Now, in the default order, and its counters. */
export function stagesOf(input: StagesInput): Stages {
  const r = readsOf(input.snapshot, input.items);
  const rows = [
    ...input.items.map((item) =>
      item.kind === 'maintenance' ? maintenanceRow(item, input, r) : issueRow(item, input, r)
    ),
    // The returns of the window: since midnight, or since the visit.
    ...input.back.filter((b) => b.at >= input.window.from).map((b) => backRow(b, input.board)),
  ].sort(byDefaultOrder);
  return { rows, counters: countersOf(rows, input) };
}
