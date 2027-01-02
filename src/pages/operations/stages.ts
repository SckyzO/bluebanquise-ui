// The stages of the Now tab: each item Detected, Assigned or In maintenance by its
// claims, and the returns of Back today; for each row, who is on it, its last update and the action
// it offers; Group by, which splits a row by person or rack; and the four counters above the table.
// A stage comes from the state, never a click.
import type { OperationsConfig } from '../../config';
import { actionName } from '../../data/actionNames';
import { formatDuration } from '../../data/age';
import { hostEvents } from '../../data/hostEvents';
import { eventLabel, isAssignment } from '../../data/journalKinds';
import type {
  Alert,
  Board,
  BoardEntry,
  ClusterEvent,
  Host,
  HostDetail,
  Snapshot,
} from '../../data/model';
import { waitingForRecord, waitingForStore } from '../../data/noData';
import { fold } from '../../data/nodeset';
import {
  isStale,
  noneLeft,
  productionSteps,
  slurmReasonParts,
  type ProductionStep,
  type StepId,
} from '../../data/production';
import type { Can } from '../../data/source';
import { noUpdateFor } from './age';
import { medianOut } from './backToday';
import { isNewSince } from './handover';
import type { NowFilters } from './params';
import { nodeCount } from './planned';
import { actionOf, byDefaultOrder, byHolders, freeHosts } from './rows';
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
  /** Who started a maintenance nobody claims; null otherwise, and while its detail is unread. */
  startedBy: string | null;
  /** The store has not said yet who is on what: with no holder, that is not nobody. */
  unknown: boolean;
}

export type LastUpdate =
  | {
      kind: 'entry';
      at: number;
      by: string;
      entryKind: BoardEntry['kind'] | 'drain';
      /**
       * The event in words, never free text: "Assigned", "Power reset", "Drain"; null for a note or
       * a logbook entry.
       */
      label: string | null;
      /** The label reads with "to" and not "by": "Assigned to jdoe". */
      isToAuthor: boolean;
      /** What a person wrote: null for a viewer, for a claim, and when nothing was. */
      text: string | null;
    }
  /** One node in maintenance: its first step not done, by its name, which a viewer reads too. */
  | { kind: 'step'; step: number; total: number; text: string | null }
  /**
   * Several nodes in maintenance: "2 of 4 ready to finish". Only once the detail and the record of
   * each are read.
   */
  | { kind: 'ready'; ready: number; total: number }
  /**
   * The store, which would say what was written, has not answered, or the detail or the record of a
   * node in maintenance is not read: that is not nothing.
   */
  | { kind: 'unknown' }
  /** Back today: how long the nodes were out; null when the entry does not say. */
  | { kind: 'out'; ms: number | null };

export interface Row {
  stage: Stage;
  item: Item | null;
  back: BackRow | null;
  hosts: string[];
  /**
   * Detected and Assigned: the item's start; maintenance: its since; Back: its time. An item whose
   * `startIsFallback` has no age to show: its start is the snapshot's time.
   */
  at: number;
  who: Who;
  lastUpdate: LastUpdate | null;
  /** Assigned only: how long nobody wrote about it, once past `noUpdateMin`. */
  noUpdateFor: number | null;
  /** In maintenance: its nodes ready to finish, record and probes of the way back done. */
  ready: number;
  /** With ?since=visit: an issue started after the visit, once the store has said when it was. */
  isNew: boolean;
  action: 'take' | 'takeOver' | 'finish' | null;
}

interface Counter {
  label: string;
  /**
   * Detected, Assigned and In maintenance count items; Back today its rows: the rows a pick shows.
   * With ?since=visit, Back counts the returns since the visit, its rows in that view.
   */
  count: number;
  /**
   * The line under the count: `PipelineStages.amount`. With ?since=visit, Detected's and Assigned's
   * say how many of their items are new: "5 new since your visit", or, with no visit, "5 new in
   * the last 24 hours".
   */
  line: string;
  /** The line warns: an Assigned item nobody wrote about past `noUpdateMin`. */
  overdue: boolean;
}

export interface Stages {
  /** In the default order; the parts of a row split by Group by follow each other in its place. */
  rows: Row[];
  /** Counted before Group by splits a row. */
  counters: Record<Stage, Counter>;
}

export interface StagesInput {
  items: readonly Item[];
  /** The returns of the window, as `backRowsOf` reads them from `window.from`. */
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
  /** Whether the source sends actions to the packs, which finishing a maintenance takes. */
  can: Pick<Can, 'actions'>;
  /**
   * Group by. Person and Rack split a row whose nodes two people, or two racks, hold: one row per
   * person or rack, the nodes nobody holds last. `DataTable` has no grouped rows, and a row stays
   * one thing to act on.
   */
  groupby: NowFilters['groupby'];
}

// Step 1 has no action of its own; the others go by their action's one name.
const STEP_NAMES: Record<StepId, string> = {
  drain: actionName('slurm', 'drain'),
  record: 'Write down what was done',
  probe: actionName('supervision', 'probe'),
  ack: actionName('supervision', 'acknowledge'),
  endMaint: actionName('supervision', 'maintenance stop'),
  resume: actionName('slurm', 'resume'),
};

const DRAIN = actionName('slurm', 'drain');

// on_fail drains a node as the pack, `supervision: ssh_check_dmesg_errors`: no person wrote it.
const PACK_AUTHOR = 'supervision';

/** What the rows read of the snapshot, indexed once. */
interface Reads {
  hosts: ReadonlyMap<string, Host>;
  sources: Snapshot['sources'];
  reads: Snapshot['reads'];
  /** The snapshot's time: step 1 reads how old a record is against it. */
  now: number;
  /** Of the nodes in maintenance only: what their steps read. */
  alerts: Map<string, Alert[]>;
  events: Map<string, ClusterEvent[]>;
}

function readsOf(snapshot: Snapshot, hosts: Iterable<string>): Reads {
  const inMaintenance = new Set(hosts);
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
    reads: snapshot.reads,
    now: snapshot.now,
    alerts,
    events,
  };
}

/**
 * A node's steps back to production; null until Supervision's detail of it is read, which gives
 * them all but Slurm's.
 */
function stepsOf(name: string, details: StagesInput['details'], r: Reads): ProductionStep[] | null {
  const detail = details.get(name);
  if (detail === undefined || detail.supervision === null || !r.hosts.has(name)) return null;
  return productionSteps({
    detail,
    alerts: r.alerts.get(name) ?? [],
    events: hostEvents(r.events.get(name) ?? [], detail),
    sources: r.sources,
    reads: r.reads,
    now: r.now,
  });
}

/**
 * The steps back of each of `hosts`, read as the rows of Now read them; a node whose detail is not
 * there is left out. The issue panel's Cause reads them through this, not a copy.
 */
export function stepsOfHosts(
  hosts: readonly string[],
  snapshot: Snapshot,
  details: ReadonlyMap<string, HostDetail>
): Map<string, ProductionStep[]> {
  const r = readsOf(snapshot, hosts);
  const steps = new Map<string, ProductionStep[]>();
  for (const name of hosts) {
    const list = stepsOf(name, details, r);
    if (list !== null) steps.set(name, list);
  }
  return steps;
}

/** The store has not said whether the record was written. */
const isUnread = (step: ProductionStep) => step.id === 'record' && step.state === 'unknown';

/**
 * The first step not done, with its place in the list; null when every step is, and when it is a
 * record that may well be written.
 */
export function nextStep(steps: readonly ProductionStep[]): { index: number; name: string } | null {
  const index = steps.findIndex((s) => s.state !== 'done');
  return index < 0 || isUnread(steps[index]) ? null : { index, name: STEP_NAMES[steps[index].id] };
}

/** The record written, then every probe passing: only actions are left. */
const isReady = (steps: ProductionStep[] | null) =>
  steps !== null && noneLeft(steps, 'record', 'probe');

/**
 * Who is on the row's nodes: the item's, or a part of them. `unknown`: the board has not answered
 * (`waitingForStore`). The panel's facts read it too.
 */
export function whoOf(item: Item, hosts: readonly string[], board: Board, unknown: boolean): Who {
  const held = new Map<string, string[]>();
  for (const name of hosts) {
    const claim = board.claimByHost.get(name);
    if (claim === undefined) continue;
    const theirs = held.get(claim.by);
    if (theirs === undefined) held.set(claim.by, [name]);
    else theirs.push(name);
  }
  const holders = [...held]
    .map(([user, theirs]) => ({
      user,
      count: theirs.length,
      hosts: theirs,
      mine: user === board.me.user,
    }))
    .sort(byHolders);
  // A maintenance whose detail is not read yet has no author to name.
  const by = item.maintenance?.by ?? '';
  return {
    holders,
    total: hosts.length,
    mine: holders.some((h) => h.mine),
    startedBy: holders.length === 0 && by !== '' ? by : null,
    unknown,
  };
}

/**
 * From when what was written on a node of `item` is about the item, in ms: the item's start, or
 * before, from the start of the signal that puts the node in it. What is older is about something
 * else. Nothing bounds a node whose signal has no known time: 0. The issue's thread reads it too.
 */
export function boundOf(item: Item, name: string): number {
  const since = item.signals.get(name)?.since ?? null;
  return since === null ? 0 : Math.min(item.start, since);
}

type EntryUpdate = Extract<LastUpdate, { kind: 'entry' }>;

/**
 * The newest of what the board last wrote on each node and of a drain a person set, never one from
 * before the node's bound (`boundOf`). Now never reads the paged journal.
 */
function entryUpdate(
  item: Item,
  hosts: readonly string[],
  board: Board,
  r: Reads,
  canRead: boolean
): EntryUpdate | null {
  let newest: EntryUpdate | null = null;
  const keep = (name: string, update: EntryUpdate) => {
    const current = update.at >= boundOf(item, name);
    if (current && (newest === null || update.at > newest.at)) newest = update;
  };
  for (const name of hosts) {
    const entry = board.lastUpdates.get(name);
    if (entry !== undefined) {
      keep(name, {
        kind: 'entry',
        at: entry.at,
        by: entry.by,
        entryKind: entry.kind,
        label: eventLabel(entry.kind, entry.action),
        isToAuthor: isAssignment(entry.kind, entry.action),
        // A claim's text is the store's ("Back in production"), not a person's: it reads by its
        // label, "Assignment ended by bbui".
        text: canRead && entry.kind !== 'claim' ? entry.text || null : null,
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
    keep(name, {
      kind: 'entry',
      at: host.slurmReasonAt,
      by,
      entryKind: 'drain',
      label: DRAIN,
      isToAuthor: false,
      text: canRead ? reason || null : null,
    });
  }
  return newest;
}

/** The board has never answered. */
const isAwaited = ({ snapshot }: StagesInput) => waitingForStore(snapshot.reads) !== null;

/** Supervision's detail of a node, or the store's record of it, is not read. */
export const isNotRead = (detail: HostDetail) =>
  detail.supervision === null || waitingForRecord(detail) !== null;

/**
 * Supervision's detail of one of `hosts`, or the store's record of it, is not read:
 * it may well be ready to finish.
 */
const lacksDetail = (hosts: readonly string[], details: StagesInput['details']) =>
  hosts.some((name) => {
    const detail = details.get(name);
    return detail !== undefined && isNotRead(detail);
  });

/** A row on the nodes `hosts` of a maintenance: all of them, or the part Group by gives. */
function maintenanceRow(item: Item, hosts: string[], input: StagesInput, r: Reads): Row {
  const who = whoOf(item, hosts, input.board, isAwaited(input));
  const steps = hosts.map((name) => stepsOf(name, input.details, r));
  const ready = steps.filter(isReady).length;
  const unseen = steps.every((s) => s === null);
  // Not read, a node would make fewer nodes ready than are. With no steps at all, the store may
  // not have answered either.
  const unread = (unseen && who.unknown) || lacksDetail(hosts, input.details);
  const first = hosts.length === 1 && steps[0] !== null ? nextStep(steps[0]) : null;
  let lastUpdate: LastUpdate | null = null;
  if (first !== null) {
    lastUpdate = { kind: 'step', step: first.index + 1, total: steps[0]!.length, text: first.name };
  } else if (unread) {
    lastUpdate = { kind: 'unknown' };
  } else if (!unseen && hosts.length > 1) {
    lastUpdate = { kind: 'ready', ready, total: hosts.length };
  }
  return {
    stage: 'maintenance',
    item,
    back: null,
    hosts,
    at: item.maintenance?.since ?? item.start,
    who,
    lastUpdate,
    noUpdateFor: null,
    ready,
    isNew: false,
    // A row on one node ready to finish, the item's or a part's, where the source can finish it.
    action: actionOf('maintenance', who, input.can.actions && hosts.length === 1 && ready === 1),
  };
}

/**
 * A row on the nodes `hosts` of an issue. Its stage is the item's: a partial claim keeps the item
 * whole, so the part of an Assigned item that nobody holds is Assigned too, reads Unassigned, and
 * offers Assign to me.
 */
function issueRow(item: Item, hosts: string[], stage: Stage, input: StagesInput, r: Reads): Row {
  const { board, config, snapshot, window } = input;
  const who = whoOf(item, hosts, board, isAwaited(input));
  const entry = entryUpdate(item, hosts, board, r, input.canRead);
  return {
    stage,
    item,
    back: null,
    hosts,
    at: item.start,
    who,
    lastUpdate: entry ?? (who.unknown ? { kind: 'unknown' } : null),
    // Only a person on it owes news.
    noUpdateFor:
      stage === 'taken' && who.holders.length > 0
        ? noUpdateFor(item, entry?.at ?? null, snapshot.now, config)
        : null,
    ready: 0,
    isNew: window.kind === 'visit' && !who.unknown && isNewSince(item, window.from),
    action: actionOf(stage, who, false),
  };
}

/** A row on the nodes `hosts` of a return: all of them, or a rack's. */
function backRow(back: BackRow, hosts: string[], board: Board): Row {
  const who: Who = {
    holders: [{ user: back.by, count: hosts.length, hosts, mine: back.by === board.me.user }],
    total: hosts.length,
    mine: false,
    startedBy: null,
    unknown: false,
  };
  return {
    stage: 'back',
    item: null,
    back,
    hosts,
    at: back.at,
    who,
    lastUpdate: { kind: 'out', ms: back.outSince === null ? null : back.at - back.outSince },
    noUpdateFor: null,
    ready: 0,
    isNew: false,
    action: actionOf('back', who, false),
  };
}

/**
 * The issue that started first. A start no first-seen time has settled is the snapshot's: no age, so
 * never the oldest. Null with none.
 */
export function oldestOf(rows: readonly Row[]): Row | null {
  let oldest: Row | null = null;
  for (const r of rows) {
    if (r.item !== null && !r.item.startIsFallback && (oldest === null || r.at < oldest.at)) {
      oldest = r;
    }
  }
  return oldest;
}

/** "3 nodes": the nodes of the rows, as a counter's line and the Overview's tiles count them. */
export function nodesOf(rows: readonly Row[]): string {
  return nodeCount(rows.reduce((n, r) => n + r.hosts.length, 0));
}

/** The most characters of a folded set that a card's line holds, on Now and on the Overview. */
export const CARD_SET_MAX = 24;

/**
 * The nodes of the oldest row, for a card's line: "c[211-212]", or "19 nodes" when the set is too
 * long for the card: its row in Now's table has it whole. One node keeps its name.
 */
function oldestNodes({ hosts }: Row): string {
  const set = fold(hosts);
  return hosts.length === 1 || set.length <= CARD_SET_MAX ? set : nodeCount(hosts.length);
}

/**
 * ", oldest 3 h (svc4)": the age and the nodes of the oldest row (`oldestOf`), after Detected's
 * count and the Overview's Issues tile; empty with none.
 */
export function oldestAge(rows: readonly Row[], now: number): string {
  const oldest = oldestOf(rows);
  return oldest === null
    ? ''
    : `, oldest ${formatDuration(now - oldest.at)} (${oldestNodes(oldest)})`;
}

function countersOf(rows: readonly Row[], input: StagesInput): Record<Stage, Counter> {
  const of = (stage: Stage) => rows.filter((r) => r.stage === stage);
  // With ?since=visit, an issue counter says how many of its rows are new, as the news counts
  // them; its number stays its rows, so a pick never shows more than it says. Its words are the
  // window's, as Back's label: with no visit, the last 24 hours. Before the store has said when the
  // last visit was, nothing is new since it.
  const windowWords =
    input.board.me.lastVisit === null ? 'in the last 24 hours' : 'since your visit';
  const news =
    input.window.kind === 'visit' && !isAwaited(input)
      ? (list: readonly Row[]) => `${list.filter((r) => r.isNew).length} new ${windowWords}`
      : null;

  const detected = of('detected');
  const taken = of('taken');
  const quiet = taken.filter((r) => r.noUpdateFor !== null).length;
  const maintenance = of('maintenance');
  // While a detail or a record is not read, the number would be too low, and no row may say so: give
  // none.
  const unread = maintenance.some((r) => lacksDetail(r.hosts, input.details));
  const ready = unread ? 0 : maintenance.reduce((n, r) => n + r.ready, 0);
  const back = of('back');
  const median = medianOut(back.map((r) => r.back!));

  return {
    detected: {
      label: 'Detected',
      count: detected.length,
      line: news?.(detected) ?? nodesOf(detected) + oldestAge(detected, input.snapshot.now),
      overdue: false,
    },
    taken: {
      label: 'Assigned',
      count: taken.length,
      line:
        news?.(taken) ??
        (quiet > 0
          ? `${quiet} without news for ${formatDuration(input.config.noUpdateMin * MINUTE)}`
          : nodesOf(taken)),
      // Only the line about news warns.
      overdue: news === null && quiet > 0,
    },
    maintenance: {
      label: 'In maintenance',
      count: maintenance.length,
      line: ready > 0 ? `${nodesOf(maintenance)}, ${ready} ready to finish` : nodesOf(maintenance),
      overdue: false,
    },
    back: {
      label: backLabel(input),
      count: back.length,
      // Short enough for one line at 1280 px.
      line: median === null ? nodesOf(back) : `median time out ${formatDuration(median)}`,
      overdue: false,
    },
  };
}

// The fourth counter says its window: with ?since=visit and no visit, the 24 hours of the news.
function backLabel({ window, board }: StagesInput): string {
  if (window.kind === 'today') return 'Back today';
  return board.me.lastVisit === null ? 'In the last 24 hours' : 'Returned since your visit';
}

function itemRow(item: Item, input: StagesInput, r: Reads): Row {
  if (item.kind === 'maintenance') return maintenanceRow(item, item.hosts, input, r);
  const taken = item.hosts.some((name) => input.board.claimByHost.has(name));
  return issueRow(item, item.hosts, taken ? 'taken' : 'detected', input, r);
}

/** A row's nodes by who holds them, most nodes first; the nodes nobody holds last. */
function byPerson(row: Row): string[][] {
  const parts = row.who.holders.map((h) => h.hosts);
  const free = freeHosts(row);
  if (free.length > 0) parts.push(free);
  return parts;
}

/** A row's nodes by rack, in the order its nodes meet them; the nodes with no rack last. */
function byRack(row: Row, r: Reads): string[][] {
  const racks = new Map<string, string[]>();
  const none: string[] = [];
  for (const name of row.hosts) {
    const rack = r.hosts.get(name)?.rack ?? null;
    const hosts = rack === null ? none : racks.get(rack);
    if (hosts !== undefined) hosts.push(name);
    else if (rack !== null) racks.set(rack, [name]);
  }
  return none.length === 0 ? [...racks.values()] : [...racks.values(), none];
}

/**
 * A row split by person or rack: each part on its own nodes, with the same item and stage, its own
 * Who, Last update, ready count and action. A row of one person or one rack stays as it is.
 */
function split(row: Row, input: StagesInput, r: Reads): Row[] {
  const parts = input.groupby === 'person' ? byPerson(row) : byRack(row, r);
  if (parts.length < 2) return [row];
  return parts.map((hosts) => {
    if (row.back !== null) return backRow(row.back, hosts, input.board);
    const item = row.item!;
    return item.kind === 'maintenance'
      ? maintenanceRow(item, hosts, input, r)
      : issueRow(item, hosts, row.stage, input, r);
  });
}

/** The rows of Now, in the default order, split by Group by, and its counters. */
export function stagesOf(input: StagesInput): Stages {
  const r = readsOf(
    input.snapshot,
    input.items.filter((i) => i.kind === 'maintenance').flatMap((i) => i.hosts)
  );
  const rows = [
    ...input.items.map((item) => itemRow(item, input, r)),
    ...input.back.map((b) => backRow(b, b.hosts, input.board)),
  ].sort(byDefaultOrder);
  return {
    rows: input.groupby === 'cause' ? rows : rows.flatMap((row) => split(row, input, r)),
    // Counted before the split: a counter counts items, not their parts.
    counters: countersOf(rows, input),
  };
}
