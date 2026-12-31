// The items of the Now tab: the signals the packs and Alertmanager give on each node, one
// cause per node, the whole racks of a cause in items of their own, named by them, and its other
// nodes grouped by the storm rule. Computed, never typed: an item exists while the packs say so.
import type { OperationsConfig } from '../../config';
import { checkTitle } from '../../data/checks';
import { matches, type AlertMatcher } from '../../data/matchers';
import type { Board, Host, HostDetail, Plan, Snapshot } from '../../data/model';
import {
  CHECK,
  LATCHED,
  latchedOn,
  readsOf,
  signalsOf,
  type RawSignal,
  type Signal,
} from '../../data/signals';
import { isWhole } from '../../data/units';
import { planSuffix } from '../../data/validate';
import type { Item } from './types';

const MINUTE = 60_000;

// The cause order on a node, its first signal naming it: a maintenance says why someone took the
// node out, a node that is gone explains the rest, alerts restate checks, and a drain is most often
// the consequence of them all. "Also on these nodes" lists the others in the same order.
// The alert that says the node is down goes by its flag: its name is the site's.
const HOST_DOWN = 'hostDown:';
const ORDER = ['maint:', HOST_DOWN, 'check:', 'alert:', 'slurm:down:', 'slurm:drain:'];
const orderOf = ({ cause, hostDown }: Pick<Signal, 'cause' | 'hostDown'>) =>
  ORDER.findIndex((prefix) => (hostDown ? HOST_DOWN : cause).startsWith(prefix));

/** A node of a cause: its place in the inventory, the signal that names it, the others. */
interface Node {
  host: Host;
  index: number;
  signal: Signal;
  /** The time of its oldest signal, over those that have one; null with none. */
  oldest: number | null;
  others: RawSignal[];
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

/**
 * The racks that fall whole among the nodes of a cause, by time: each with the nodes of its own
 * window, whatever fell before it. Whole: their share of every inventory host of the rack, whatever
 * its type, is past `stormRackPercent` (`isWhole`). In the order they start to fall.
 *
 * A rack's window is the first where it is whole, not the fullest: a row does not lose its first
 * nodes, nor become younger, when others fall later.
 */
function wholeRacks(
  nodes: readonly Node[],
  rackSize: ReadonlyMap<string, number>,
  { stormRackPercent }: OperationsConfig,
  span: number
): Node[][] {
  const byRack = new Map<string, Node[]>();
  for (const node of nodes) {
    const { rack } = node.host;
    // A host with no rack is in none.
    if (rack === null) continue;
    const list = byRack.get(rack);
    if (list === undefined) byRack.set(rack, [node]);
    else list.push(node);
  }
  const whole: Node[][] = [];
  for (const [rack, list] of byRack) {
    const size = rackSize.get(rack)!;
    let end = 0;
    const from = list.findIndex((first, start) => {
      while (end < list.length && timeOf(list[end]) - timeOf(first) <= span) end++;
      return isWhole(end - start, size, stormRackPercent);
    });
    if (from !== -1) whole.push(list.slice(from, end));
  }
  return whole.sort((a, b) => byTime(a[0], b[0]));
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
 * The title of the nodes a plan held at its end: still in its maintenance, signed
 * with its id, and in its `held`. "Plan ended: still fails Kernel errors (dmesg)", by the first
 * check that fails on them, or "Plan ended: still fails" with none failing now. "Plan ended: not
 * checked" when the last pass left a probe unchecked and nothing else holds them, and "Plan ended: a
 * step failed" when one failed on them, as the call that brings them back. Null for any other
 * maintenance: one someone started on a held node since is theirs, and keeps its reason.
 */
function heldTitle(
  nodes: Node[],
  maintenance: NonNullable<Item['maintenance']>,
  held: readonly Plan[]
): string | null {
  const plan = held.find((p) => {
    if (!maintenance.reason.endsWith(planSuffix(p.id, p.by))) return false;
    const names = new Set(p.held);
    return nodes.every((n) => names.has(n.host.name));
  });
  if (plan === undefined) return null;
  const check = nodes.map((n) => n.host.failed.at(0)).find((id) => id !== undefined);
  if (check !== undefined) return `Plan ended: still fails ${checkTitle(check)}`;
  if (nodes.some((n) => n.host.latched)) return 'Plan ended: still fails';
  const failed = new Set(plan.failed);
  if (nodes.some((n) => failed.has(n.host.name))) return 'Plan ended: a step failed';
  const isUnchecked = nodes.some((n) => n.host.notChecked.length > 0);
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
      itemOf(together.flat(), true, held)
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
    const firstSeen = (s: RawSignal) => board.firstSeen.get(`${host.name}|${s.cause}`);
    const known = raw.at ?? firstSeen(raw);
    const errors = r.readErrors.get(host.name) ?? [];
    const sinceOf = (s: RawSignal) => {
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

/** The item a node is in: one at most, so `?issue=<node>` finds it after any regrouping. */
export function itemOfHost(items: readonly Item[], host: string): Item | undefined {
  return items.find((i) => i.hosts.includes(host));
}

/** The firing alerts with no `host` label: about no node, so in no item. */
export function hostlessFiring(snapshot: Snapshot): number {
  return snapshot.alerts.filter((a) => a.host === null && a.state === 'firing').length;
}
