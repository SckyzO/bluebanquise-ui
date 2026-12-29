// The items of the Now tab (spec §3): the signals the packs and Alertmanager give on each node, one
// cause per node, the whole racks of a cause in items of their own, named by them, and its other
// nodes grouped by the storm rule. Computed, never typed: an item exists while the packs say so.
import type { OperationsConfig } from '../../config';
import { checkLabel, checkShort, checksOfError } from '../../data/checks';
import { hostEvents } from '../../data/hostEvents';
import { matches, type AlertMatcher } from '../../data/matchers';
import type {
  Alert,
  Board,
  ClusterEvent,
  Host,
  HostDetail,
  Plan,
  Snapshot,
} from '../../data/model';
import { inMaintenance, isStale, slurmOut, slurmReasonParts } from '../../data/production';
import { isWhole } from '../../data/units';
import { planSuffix } from '../../data/validate';
import type { EndedKey } from '../../store/firstSeen';
import type { Chip, Item, Signal } from './types';

const MINUTE = 60_000;

const BY_SEVERITY: Record<Alert['severity'], { chip: Chip; rank: number }> = {
  critical: { chip: 'Critical', rank: 0 },
  warning: { chip: 'Warning', rank: 2 },
  info: { chip: 'Info', rank: 3 },
};

// The cause order on a node, its first signal naming it: a maintenance says why someone took the
// node out, a node that is gone explains the rest, alerts restate checks, and a drain is most often
// the consequence of them all. "Also on these nodes" lists the others in the same order.
// The alert that says the node is down goes by its flag: its name is the site's.
const HOST_DOWN = 'hostDown:';
const ORDER = ['maint:', HOST_DOWN, 'check:', 'alert:', 'slurm:down:', 'slurm:drain:'];
const orderOf = ({ cause, hostDown }: Pick<Signal, 'cause' | 'hostDown'>) =>
  ORDER.findIndex((prefix) => (hostDown ? HOST_DOWN : cause).startsWith(prefix));

// A signal before its time is settled: `at` is null when it has none of its own.
type Raw = Omit<Signal, 'host' | 'at' | 'atIsFallback' | 'since'> & { at: number | null };
// A maintenance signal carries who and why, for its item.
type Found = Raw & { maintenance?: Item['maintenance'] };

/** A Supervision Error event, by the checks it names. */
interface SupervisionError {
  ts: number;
  checks: string[];
}

/** The alerts of a host that are a signal. */
interface HostAlerts {
  /**
   * The one that says it is down: of those that do, one that fires before one that is silenced,
   * then the most severe, then the oldest.
   */
  down: Alert | undefined;
  /** Those that say something else, at most one per name, the most severe, then oldest, first. */
  others: Alert[];
}

/** What the signals read of a snapshot, indexed once for all its hosts. */
interface Reads {
  sources: Snapshot['sources'];
  now: number;
  alerts: Map<string, HostAlerts>;
  /** By host: its Supervision Error events, newest first. */
  errors: Map<string, SupervisionError[]>;
  /**
   * The same with the events read of the hosts in error, for the ages alone: they come one host at
   * a time, and not for all, so by them a group would split while it is read.
   */
  readErrors: Map<string, SupervisionError[]>;
  /** By id: when each silence ends. */
  silenceEnds: Map<string, number>;
  details: ReadonlyMap<string, HostDetail>;
  /** By `<host>|<cause>`: when the board first saw it. */
  firstSeen: Board['firstSeen'];
}

const bySeverity = (a: Alert, b: Alert) =>
  BY_SEVERITY[a.severity].rank - BY_SEVERITY[b.severity].rank ||
  a.since - b.since ||
  (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);

/** A host's alerts, by what they say of it. `isDown`: the alert says that its host is down. */
function hostAlertsOf(list: Alert[], isDown: (a: Alert) => boolean): HostAlerts {
  const sorted = [...list].sort(bySeverity);
  // Looked for before the names are told apart: a more severe alert of the same name can be about
  // something else, another job's exporter say.
  const saysDown = sorted.filter(isDown);
  const down = saysDown.find((a) => a.state === 'firing') ?? saysDown[0];
  // Two alerts of one name are one cause on the node: the first, the most severe, stands for it.
  const names = new Set<string>();
  const others = sorted.filter((a) => {
    // Two that say that the host is down are one signal, whatever their names.
    if (isDown(a) || names.has(a.name)) return false;
    names.add(a.name);
    return true;
  });
  return { down, others };
}

const isError = (e: ClusterEvent) => e.kind === 'Error' && e.src === 'supervision';

/** The Supervision errors of a host among its events, newest first. */
const errorsOf = (events: readonly ClusterEvent[]): SupervisionError[] =>
  events
    .filter(isError)
    .map((e) => ({ ts: e.ts, checks: checksOfError(e.text) }))
    .sort((a, b) => b.ts - a.ts);

function readsOf(
  snapshot: Snapshot,
  details: ReadonlyMap<string, HostDetail>,
  isDown: (a: Alert) => boolean,
  { firstSeen }: Pick<Board, 'firstSeen'> = snapshot.board
): Reads {
  const byHost = new Map<string, Alert[]>();
  for (const a of snapshot.alerts) {
    // A pending alert is not firing yet, and one with no host label is about no node. An inhibited
    // one repeats the alert that inhibits it (the host-down one) on the same node: it is left out,
    // from the cause and from "Also on these nodes".
    if (a.host === null || (a.state !== 'firing' && a.state !== 'silenced')) continue;
    const list = byHost.get(a.host);
    if (list === undefined) byHost.set(a.host, [a]);
    else list.push(a);
  }
  const alerts = new Map([...byHost].map(([host, list]) => [host, hostAlertsOf(list, isDown)]));
  const events = new Map<string, ClusterEvent[]>();
  for (const e of snapshot.events) {
    if (!isError(e) || e.host === null) continue;
    const list = events.get(e.host);
    if (list === undefined) events.set(e.host, [e]);
    else list.push(e);
  }
  // A host in maintenance or in error has events of its own routes too.
  const inError = new Map<string, ClusterEvent[]>();
  for (const [host, detail] of details) {
    const list = hostEvents(events.get(host) ?? [], detail);
    (inMaintenance(detail.host) ? events : inError).set(host, list);
  }
  const errors = new Map([...events].map(([host, list]) => [host, errorsOf(list)]));
  const read = [...inError].map(([host, list]) => [host, errorsOf(list)] as const);
  return {
    sources: snapshot.sources,
    now: snapshot.now,
    alerts,
    errors,
    readErrors: new Map([...errors, ...read]),
    silenceEnds: new Map(snapshot.silences.map((s) => [s.id, s.endsAt])),
    details,
    firstSeen,
  };
}

// The cause of an alert: `alert:<name>`.
const ALERT = 'alert:';

/** The alert's name in a cause, `NodeDown` in `alert:NodeDown`; null for any other cause. */
export const alertOf = (cause: string): string | null =>
  cause.startsWith(ALERT) ? cause.slice(ALERT.length) : null;

function alertSignal(a: Alert, hostDown: boolean, silenceEnds: ReadonlyMap<string, number>): Raw {
  const label = hostDown ? 'Node down' : a.name;
  // Silenced until the last of the silences Alertmanager names for it ends. A time interval mutes
  // with no silence: no end to say.
  let until: number | null = null;
  for (const id of a.silencedBy ?? []) {
    const end = silenceEnds.get(id);
    if (end !== undefined && (until === null || end > until)) until = end;
  }
  return {
    cause: `${ALERT}${a.name}`,
    label,
    publicLabel: label,
    also: label,
    ...BY_SEVERITY[a.severity],
    at: a.since,
    silencedUntil: until,
    summary: a.summary,
    hostDown,
  };
}

const CHECK = 'check:';
const LATCHED = `${CHECK}latched`;

/**
 * When a check failed: by the newest Error event, the one that latched the error. An older event
 * that names it is of a failure settled since. Undefined when the newest does not name it.
 */
const latchedOn = (check: string, errors: readonly SupervisionError[]) => {
  const newest = errors.at(0);
  return newest?.checks.includes(check) ? newest.ts : undefined;
};

/** A check as Now names it: "Kernel errors (dmesg)", or its id alone for one the UI does not know. */
function checkTitle(id: string): string {
  const name = checkLabel(id);
  return name === id ? name : `${name} (${checkShort(id)})`;
}

/**
 * The first check that fails, in the pack's order; with none failing now, a latched error takes the
 * first check its newest Error event names, else the first one that failed for the board and was not
 * checked since, so that the issue stays the same one, else `check:latched`. A check's time is that
 * of the newest Error event, when it names it: one that fails after the error latched has none.
 */
function checkSignal(
  h: Host,
  errors: readonly SupervisionError[],
  firstSeen: Board['firstSeen']
): Raw | null {
  if (h.failed.length === 0 && !h.latched) return null;
  const newest = errors.at(0);
  const id =
    h.failed.at(0) ??
    newest?.checks.at(0) ??
    h.notChecked.find((check) => firstSeen.has(`${h.name}|${CHECK}${check}`));
  const name = id === undefined ? 'Latched error' : checkLabel(id);
  const label = id === undefined ? name : checkTitle(id);
  return {
    cause: id === undefined ? LATCHED : `${CHECK}${id}`,
    label,
    publicLabel: label,
    also: name,
    chip: 'Error',
    rank: 1,
    at: (id === undefined ? newest?.ts : latchedOn(id, errors)) ?? null,
    silencedUntil: null,
    summary: null,
    hostDown: false,
  };
}

/** Its reason without the `[<user>]` prefix: whoever drained it, the same reason is one cause. */
function slurmSignal(h: Host): Raw | null {
  if (h.slurm !== 'down' && h.slurm !== 'drain') return null;
  const { reason } = slurmReasonParts(h.slurmReason);
  const down = h.slurm === 'down';
  const state = down ? 'down' : 'drained';
  return {
    cause: `slurm:${h.slurm}:${reason}`,
    label: reason === '' ? `Slurm: ${state}` : `Slurm: ${state}, ${reason}`,
    // The reason is free text: someone wrote it.
    publicLabel: `Slurm: ${state}`,
    also: `Slurm ${state}`,
    chip: down ? 'Down' : 'Drained',
    rank: down ? 1 : 3,
    at: h.slurmReasonAt,
    silencedUntil: null,
    summary: null,
    hostDown: false,
  };
}

function maintenanceSignal(
  detail: HostDetail | undefined,
  now: number
): Raw & { maintenance: NonNullable<Item['maintenance']> } {
  // Supervision's summary says maintenance, its detail says who, why and since when. Until the
  // detail is read, the node is still in maintenance, not in some issue of its other signals, with
  // no time of its own.
  const read = detail?.supervision?.maintenance ?? { by: '', reason: '', since: null };
  // Supervision may also know who and why, and not since when.
  const { by, reason, since: at } = read;
  return {
    cause: `maint:${by}:${reason}`,
    label: reason === '' ? 'In maintenance' : reason,
    publicLabel: 'In maintenance',
    also: 'In maintenance',
    chip: 'Maintenance',
    rank: 4,
    at,
    silencedUntil: null,
    summary: null,
    hostDown: false,
    maintenance: { by, reason, since: at ?? now },
  };
}

/** Every signal of a host, its cause first. A pack with no fresh data on it gives none. */
function signalsOf(h: Host, r: Reads): Found[] {
  const input = { detail: { host: h }, sources: r.sources };
  const supervision = !isStale(input, 'supervision');
  const { down, others = [] } = r.alerts.get(h.name) ?? {};
  const signals: Found[] = [];
  if (supervision && inMaintenance(h)) {
    signals.push(maintenanceSignal(r.details.get(h.name), r.now));
  }
  if (down !== undefined) signals.push(alertSignal(down, true, r.silenceEnds));
  const check = supervision ? checkSignal(h, r.errors.get(h.name) ?? [], r.firstSeen) : null;
  if (check !== null) signals.push(check);
  for (const a of others) signals.push(alertSignal(a, false, r.silenceEnds));
  const slurm = isStale(input, 'slurm') ? null : slurmSignal(h);
  if (slurm !== null) signals.push(slurm);
  return signals;
}

/** A node of a cause: its place in the inventory, the signal that names it, the others. */
interface Node {
  host: Host;
  index: number;
  signal: Signal;
  /** The time of its oldest signal, over those that have one; null with none. */
  oldest: number | null;
  others: Raw[];
  maintenance: Item['maintenance'];
}

/** `nodes` in groups, by a window of `span` on the first of each: it does not slide. By time. */
function windowsOf<T>(nodes: readonly T[], at: (node: T) => number, span: number): T[][] {
  const groups: T[][] = [];
  for (const node of nodes) {
    const group = groups.at(-1);
    if (group === undefined || at(node) - at(group[0]) > span) groups.push([node]);
    else group.push(node);
  }
  return groups;
}

const timeOf = (n: Node) => n.signal.at;

/** The most nodes that one window of `span` holds, the earliest such window on a tie. By time. */
function fullestWindow(nodes: readonly Node[], span: number): readonly Node[] {
  let from = 0;
  let best = { from: 0, to: 0 };
  nodes.forEach((node, i) => {
    while (timeOf(node) - timeOf(nodes[from]) > span) from++;
    if (i + 1 - from > best.to - best.from) best = { from, to: i + 1 };
  });
  return nodes.slice(best.from, best.to);
}

/**
 * The racks that fall whole among the nodes of a cause, by time: each with the nodes that fell in
 * its own window, whatever fell before them. Whole: their share of every inventory host of the rack,
 * whatever its type, is past `stormRackPercent` (`isWhole`). In the order they start to fall.
 */
function wholeRacks(
  nodes: readonly Node[],
  rackSize: ReadonlyMap<string, number>,
  { stormRackPercent }: OperationsConfig,
  span: number
): (readonly Node[])[] {
  const byRack = new Map<string, Node[]>();
  for (const node of nodes) {
    const { rack } = node.host;
    // A host with no rack is in none.
    if (rack === null) continue;
    const list = byRack.get(rack);
    if (list === undefined) byRack.set(rack, [node]);
    else list.push(node);
  }
  return [...byRack]
    .map(([rack, list]) => ({ size: rackSize.get(rack)!, fell: fullestWindow(list, span) }))
    .filter(({ size, fell }) => isWhole(fell.length, size, stormRackPercent))
    .map(({ fell }) => fell)
    .sort((a, b) => byTime(a[0], b[0]));
}

function titlesOf(s: Signal, racks: string[]): [title: string, publicTitle: string] {
  if (racks.length === 0) return [s.label, s.publicLabel];
  const list = racks.join(', ');
  if (s.hostDown) {
    const down = racks.length === 1 ? `Rack ${list} is down` : `Racks ${list} are down`;
    return [down, down];
  }
  const where = racks.length === 1 ? `in rack ${list}` : `in racks ${list}`;
  return [`${s.label} ${where}`, `${s.publicLabel} ${where}`];
}

/** "Also on these nodes": each other signal's name, by the nodes that have it, most first. */
function alsoOf(nodes: Node[]): Item['also'] {
  const found = new Map<string, { label: string; count: number; order: number }>();
  for (const { others } of nodes) {
    for (const label of new Set(others.map((o) => o.also))) {
      const kept = found.get(label);
      if (kept !== undefined) kept.count++;
      else
        found.set(label, {
          label,
          count: 1,
          order: orderOf(others.find((o) => o.also === label)!),
        });
    }
  }
  return [...found.values()]
    .sort((a, b) => b.count - a.count || a.order - b.order || (a.label < b.label ? -1 : 1))
    .map(({ label, count }) => ({ label, count }));
}

/**
 * The title of the nodes a plan held at its end (spec section 9): still in its maintenance, signed
 * with its id, and in its `held`. "Plan ended: still fails Kernel errors (dmesg)", by the first
 * check that fails on them, or "Plan ended: still fails" with none failing now. "Plan ended: not
 * checked" when the last pass left a probe unchecked and nothing else holds them. Null for any other
 * maintenance: one someone started on a held node since is theirs, and keeps its reason.
 */
function heldTitle(
  nodes: Node[],
  maintenance: NonNullable<Item['maintenance']>,
  held: readonly Plan[]
): string | null {
  const plan = held.find(
    (p) =>
      maintenance.reason.endsWith(planSuffix(p.id, p.by)) &&
      nodes.every((n) => p.held.includes(n.host.name))
  );
  if (plan === undefined) return null;
  const check = nodes.map((n) => n.host.failed.at(0)).find((id) => id !== undefined);
  if (check !== undefined) return `Plan ended: still fails ${checkTitle(check)}`;
  const isUnchecked =
    nodes.some((n) => n.host.notChecked.length > 0) && !nodes.some((n) => n.host.latched);
  return isUnchecked ? 'Plan ended: not checked' : 'Plan ended: still fails';
}

/**
 * When an issue started, null when no node gives a time: with the first signal that names it, or
 * before when every node had an older signal, from when the last of them did. A node drained for
 * weeks does not make its rack down for weeks. A node with no time says nothing.
 */
function issueStart(nodes: readonly Node[]): number | null {
  const oldest = nodes.map((n) => n.oldest).filter((at) => at !== null);
  if (oldest.length === 0) return null;
  // Its own time groups it. A first-seen one can be of an earlier failure: `since` is then later.
  const named = nodes.flatMap(({ signal: { at, atIsFallback, since } }) =>
    atIsFallback || since === null ? [] : [Math.max(at, since)]
  );
  return Math.min(Math.max(...oldest), ...named);
}

const inInventoryOrder = (nodes: readonly Node[]) => [...nodes].sort((a, b) => a.index - b.index);

// On a tie, a node with a time of its own goes first: it starts the group.
const byTime = (a: Node, b: Node) =>
  a.signal.at - b.signal.at ||
  Number(a.signal.atIsFallback) - Number(b.signal.atIsFallback) ||
  a.index - b.index;

/**
 * One item from nodes of one cause, the earliest first. `isRack`: they are whole racks, which name
 * it. `held`: the held plans.
 */
function itemOf(group: readonly Node[], isRack: boolean, held: readonly Plan[]): Item {
  const first = group[0];
  const nodes = inInventoryOrder(group);
  const hosts = nodes.map((n) => n.host.name);
  const racks = isRack ? [...new Set(nodes.map((n) => n.host.rack!))] : [];
  const maintenance = first.maintenance;
  // A maintenance is as old as itself, whatever else is wrong on its nodes.
  const known = first.signal.atIsFallback ? null : first.signal.at;
  const start = maintenance === null ? issueStart(nodes) : known;
  const [reasonTitle, publicTitle] = titlesOf(first.signal, racks);
  // A viewer still reads "In maintenance", as for any maintenance.
  const planEnded = maintenance === null ? null : heldTitle(nodes, maintenance, held);
  const title = planEnded ?? reasonTitle;
  const ends = nodes.map((n) => n.signal.silencedUntil);
  return {
    cause: first.signal.cause,
    kind: maintenance === null ? 'issue' : 'maintenance',
    title,
    publicTitle,
    chip: first.signal.chip,
    rank: first.signal.rank,
    hosts,
    racks,
    start: start ?? first.signal.at,
    startIsFallback: start === null,
    signals: new Map(nodes.map((n) => [n.host.name, n.signal])),
    also: alsoOf(nodes),
    // Silenced while every node is, until the first of their silences ends.
    silencedUntil: ends.every((e): e is number => e !== null) ? Math.min(...ends) : null,
    maintenance,
  };
}

/**
 * The items of the nodes of one cause: the storm rule. A window is anchored on its first node, not
 * chained, so a slow cascade does not become one row. By the signals that name the nodes, never by
 * their age: an old drain would take its node out of the group.
 *
 * The whole racks come first, then the nodes that are left: a rack that falls and the nodes that
 * fail elsewhere are two faults, for two people, and the ones must not hide the other. The racks
 * that start to fall in one window share an item.
 */
function itemsOfCause(
  group: readonly Node[],
  rackSize: ReadonlyMap<string, number>,
  config: OperationsConfig,
  held: readonly Plan[]
): Item[] {
  const span = config.stormWindowMin * MINUTE;
  const nodes = [...group].sort(byTime);
  // Planned work is never a storm: the rack rule is for issues only, taken or not.
  const racks = nodes[0].maintenance === null ? wholeRacks(nodes, rackSize, config, span) : [];
  const named = new Set(racks.flat());
  return [
    ...windowsOf(racks, (rack) => timeOf(rack[0]), span).map((together) =>
      itemOf(together.flat().sort(byTime), true, held)
    ),
    ...windowsOf(
      nodes.filter((n) => !named.has(n)),
      timeOf,
      span
    ).map((elsewhere) => itemOf(elsewhere, false, held)),
  ];
}

/**
 * The items of the snapshot. `details` are the host details of the nodes in maintenance, and of those
 * in error, whose events count for the ages alone. The board gives the first-seen times of the
 * signals with no time of their own, the snapshot's time standing in for one not seen yet (a
 * viewer's board has none). Ordered by rank, then the oldest;
 * a tie keeps the order the causes are met in the inventory, as the rows sort again anyway.
 * `hostDown`: the matchers of the alert that says a host is down.
 */
export function itemsOf(
  snapshot: Snapshot,
  board: Board,
  details: ReadonlyMap<string, HostDetail>,
  config: OperationsConfig,
  hostDown: readonly AlertMatcher[]
): Item[] {
  const r = readsOf(snapshot, details, (a) => matches(hostDown, a.labels), board);
  const rackSize = new Map<string, number>();
  const byCause = new Map<string, Node[]>();
  snapshot.hosts.forEach((host, index) => {
    if (host.rack !== null) rackSize.set(host.rack, (rackSize.get(host.rack) ?? 0) + 1);
    const [first, ...others] = signalsOf(host, r);
    if (first === undefined) return;
    const { maintenance = null, ...raw } = first;
    const firstSeen = (s: Raw) => board.firstSeen.get(`${host.name}|${s.cause}`);
    const known = raw.at ?? firstSeen(raw);
    const errors = r.readErrors.get(host.name) ?? [];
    const sinceOf = (s: Raw) => {
      if (!s.cause.startsWith(CHECK)) return s.at ?? firstSeen(s);
      const id = s.cause.slice(CHECK.length);
      return (s.cause === LATCHED ? errors.at(0)?.ts : latchedOn(id, errors)) ?? firstSeen(s);
    };
    const signals = [raw, ...others];
    // A host has one check signal, for the first that fails: the others count too, so that one more
    // failure does not make it younger.
    const checks = signals.some((s) => s.cause.startsWith(CHECK)) ? host.failed.slice(1) : [];
    const times = [
      ...signals.map(sinceOf),
      ...checks.map((check) => latchedOn(check, errors)),
    ].filter((at) => at !== undefined);
    const node: Node = {
      host,
      index,
      signal: {
        ...raw,
        host: host.name,
        at: known ?? snapshot.now,
        atIsFallback: known === undefined,
        since: sinceOf(raw) ?? null,
      },
      oldest: times.length === 0 ? null : Math.min(...times),
      others,
      maintenance,
    };
    // The nodes that are down share an item, whatever the alert that says it, and none with a node
    // that has an alert of the same name.
    const key = raw.hostDown ? HOST_DOWN : raw.cause;
    const nodes = byCause.get(key);
    if (nodes === undefined) byCause.set(key, [node]);
    else nodes.push(node);
  });

  const held = board.plans.filter((p) => p.state === 'held');
  const items = [...byCause.values()].flatMap((nodes) =>
    itemsOfCause(nodes, rackSize, config, held)
  );
  return items.sort((a, b) => a.rank - b.rank || a.start - b.start);
}

/**
 * The `<host>|<cause>` keys of the signals with no time of their own, sorted: what the UI sends
 * the store for their first-seen times.
 */
export function untimedKeys(snapshot: Snapshot): string[] {
  // A maintenance gets its time with its detail, not from the store: never sent, so the details
  // are not needed here. An alert has its own time, so which one says that a host is down is not
  // either.
  const r = readsOf(snapshot, new Map(), () => false);
  const keys: string[] = [];
  for (const h of snapshot.hosts) {
    for (const s of signalsOf(h, r)) {
      if (s.at === null && s.maintenance === undefined) keys.push(`${h.name}|${s.cause}`);
    }
  }
  return keys.sort();
}

// The check a pass runs first: when it fails, the others that go over SSH are not run.
const GATE = 'ssh';

/** Whether Supervision says that the failure of `cause` is over: the check was run, and passed. */
function isCheckOver(h: Host, cause: string, errors: readonly SupervisionError[]): boolean {
  const state = h.packs.supervision;
  // Under a maintenance, the checks that fail are not always read.
  if ((state !== 'ok' && state !== 'error') || h.neverProbed) return false;
  if (cause === LATCHED) return !h.latched;
  const id = cause.slice(CHECK.length);
  if (h.failed.includes(id) || h.failed.includes(GATE) || h.notChecked.includes(id)) return false;
  // One that passes again may be what latched the error: that one waits for an acknowledge.
  return !h.latched || (errors.length > 0 && latchedOn(id, errors) === undefined);
}

/**
 * The keys of the board whose failure is over, sorted, for the store to forget them: the next failure
 * is then not as old. Only what a pack says ends one: a check it did not run, a host it does not name
 * or a pack with no fresh data ends none. Slurm ends a drain or a down when the node is back, whatever
 * its reason has become.
 *
 * What is not stale is at most three refresh periods old: that is `at`, and a key first seen since is
 * left out, as another page may have seen it fail after this one read the pack.
 */
export function endedKeys(snapshot: Snapshot): EndedKey[] {
  const { board, sources, reads, now } = snapshot;
  // Most often there is none, and this runs at every snapshot.
  if (board.firstSeen.size === 0) return [];
  const hosts = new Map(snapshot.hosts.map((h) => [h.name, h]));
  const r = readsOf(snapshot, new Map(), () => false);
  const ended: EndedKey[] = [];
  for (const [key, seen] of board.firstSeen) {
    const bar = key.indexOf('|');
    const h = hosts.get(key.slice(0, bar));
    const cause = key.slice(bar + 1);
    if (h === undefined) continue;
    const pack = cause.startsWith(CHECK) ? 'supervision' : 'slurm';
    const { refresh, judgedAt = now } = sources[pack];
    if (isStale({ detail: { host: h }, sources }, pack) || refresh === null) continue;
    const at = judgedAt - 3 * refresh * 1000;
    if (seen >= at) continue;
    // Of a host with a check that fails, only Supervision's list says whether an error is latched.
    const listed = reads.supervisionHosts.asOf ?? -Infinity;
    if (pack === 'supervision' && h.failed.length > 0 && seen >= listed) continue;
    const over =
      pack === 'supervision'
        ? isCheckOver(h, cause, r.errors.get(h.name) ?? [])
        : h.slurm !== null && !slurmOut(h);
    if (over) ended.push({ key, at });
  }
  return ended.sort((a, b) => (a.key < b.key ? -1 : 1));
}

/** The item a node is in: one at most, so `?issue=<node>` finds it after any regrouping. */
export function itemOfHost(items: readonly Item[], host: string): Item | undefined {
  return items.find((i) => i.hosts.includes(host));
}

/** The firing alerts with no `host` label: about no node, so in no item. */
export function hostlessFiring(snapshot: Snapshot): number {
  return snapshot.alerts.filter((a) => a.host === null && a.state === 'firing').length;
}
