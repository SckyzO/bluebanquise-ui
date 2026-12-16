// The items of the Now tab (spec §3): the signals the packs and Alertmanager give on each node, one
// cause per node, the nodes of a cause grouped by the storm rule, and a group named by its rack
// past a share of it. Computed, never typed: an item exists while the packs say so.
import type { OperationsConfig } from '../../config';
import { checkLabel } from '../../data/checks';
import type {
  Alert,
  Board,
  ClusterEvent,
  Host,
  HostDetail,
  Silence,
  Snapshot,
} from '../../data/model';
import { inMaintenance, isStale } from '../../data/production';
import { slurmReasonParts } from '../host/production';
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
const ORDER = ['maint:', 'alert:NodeDown', 'check:', 'alert:', 'slurm:down:', 'slurm:drain:'];
const orderOf = (cause: string) => ORDER.findIndex((prefix) => cause.startsWith(prefix));

// A signal before its time is settled: `at` is null when it has none of its own.
type Raw = Omit<Signal, 'host' | 'at'> & { at: number | null };
// A maintenance signal carries who and why, for its item.
type Found = Raw & { maintenance?: Item['maintenance'] };

/** What the signals read of a snapshot, indexed once for all its hosts. */
interface Reads {
  sources: Snapshot['sources'];
  now: number;
  /** By host: the alerts that are a signal, at most one per name, the most severe, then oldest, first. */
  alerts: Map<string, Alert[]>;
  /** By host: its newest Supervision Error event. */
  errors: Map<string, ClusterEvent>;
  active: Silence[];
  details: ReadonlyMap<string, HostDetail>;
}

const bySeverity = (a: Alert, b: Alert) =>
  BY_SEVERITY[a.severity].rank - BY_SEVERITY[b.severity].rank ||
  a.since - b.since ||
  (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);

function readsOf(snapshot: Snapshot, details: ReadonlyMap<string, HostDetail>): Reads {
  const alerts = new Map<string, Alert[]>();
  for (const a of snapshot.alerts) {
    // A pending alert is not firing yet, and one with no host label is about no node. An inhibited
    // one repeats the alert that inhibits it (NodeDown) on the same node: it is left out, from the
    // cause and from "Also on these nodes".
    if (a.host === null || (a.state !== 'firing' && a.state !== 'silenced')) continue;
    const list = alerts.get(a.host);
    if (list === undefined) alerts.set(a.host, [a]);
    else list.push(a);
  }
  for (const [host, list] of alerts) {
    list.sort(bySeverity);
    // Two alerts of one name are one cause on the node: the first, the most severe, stands for it.
    const names = new Set<string>();
    alerts.set(
      host,
      list.filter((a) => !names.has(a.name) && names.add(a.name))
    );
  }
  const errors = new Map<string, ClusterEvent>();
  for (const e of snapshot.events) {
    if (e.kind !== 'Error' || e.src !== 'supervision' || e.host === null) continue;
    const kept = errors.get(e.host);
    if (kept === undefined || e.ts > kept.ts) errors.set(e.host, e);
  }
  return {
    sources: snapshot.sources,
    now: snapshot.now,
    alerts,
    errors,
    active: snapshot.silences.filter((s) => s.state === 'active'),
    details,
  };
}

// Alertmanager's rule: every matcher holds on the alert's labels, a label the alert lacks read as
// empty, a regular expression matching the whole value. A pattern JavaScript cannot read (RE2's
// `(?i)`) matches nothing here: the row then misses its "until", not its alert.
function silences(s: Silence, a: Alert): boolean {
  const labels: Record<string, string> = {
    alertname: a.name,
    severity: a.severity,
    host: a.host ?? '',
    rack: a.rack ?? '',
  };
  return s.matchers.every((m) => {
    const value = labels[m.name] ?? '';
    if (!m.isRegex) return (value === m.value) === m.isEqual;
    let pattern: RegExp;
    try {
      pattern = new RegExp(`^(?:${m.value})$`);
    } catch {
      return false;
    }
    return pattern.test(value) === m.isEqual;
  });
}

function alertSignal(a: Alert, label: string, active: Silence[]): Raw {
  let until: number | null = null;
  if (a.state === 'silenced') {
    // Silenced until the last silence on it ends.
    for (const s of active) {
      if ((until === null || s.endsAt > until) && silences(s, a)) until = s.endsAt;
    }
  }
  return {
    cause: `alert:${a.name}`,
    label,
    publicLabel: label,
    also: label,
    ...BY_SEVERITY[a.severity],
    at: a.since,
    silencedUntil: until,
  };
}

// "Failed: ssh, dmesg", as the pack writes it; the simulator's seeds write "failed: dmesg".
const FAILED = /^failed:\s*([^,\s]+)/i;

/**
 * The first check that fails, in the pack's order; with none failing now, a latched error takes the
 * first check its newest Error event names, else `check:latched`. Its time is that event's; with
 * none, it has no time of its own.
 */
function checkSignal(h: Host, error: ClusterEvent | undefined): Raw | null {
  if (h.failed.length === 0 && !h.latched) return null;
  const id = h.failed[0] ?? (error === undefined ? undefined : FAILED.exec(error.text)?.[1]);
  const name = id === undefined ? 'Latched error' : checkLabel(id);
  const label = id === undefined || name === id ? name : `${name} (${id})`;
  return {
    cause: `check:${id ?? 'latched'}`,
    label,
    publicLabel: label,
    also: name,
    chip: 'Error',
    rank: 1,
    at: error?.ts ?? null,
    silencedUntil: null,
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
  };
}

function maintenanceSignal(
  detail: HostDetail | undefined,
  now: number
): Raw & { maintenance: NonNullable<Item['maintenance']> } {
  // Supervision's summary says maintenance, its detail says who and why. Until the detail is read,
  // the node is still in maintenance, not in some issue of its other signals.
  const maintenance = detail?.supervision.maintenance ?? { by: '', reason: '', since: now };
  const { by, reason, since } = maintenance;
  return {
    cause: `maint:${by}:${reason}`,
    label: reason === '' ? 'In maintenance' : reason,
    publicLabel: 'In maintenance',
    also: 'In maintenance',
    chip: 'Maintenance',
    rank: 4,
    at: since,
    silencedUntil: null,
    maintenance,
  };
}

/** Every signal of a host, its cause first. A pack with no fresh data on it gives none. */
function signalsOf(h: Host, r: Reads): Found[] {
  const input = { detail: { host: h }, sources: r.sources };
  const supervision = !isStale(input, 'supervision');
  const alerts = r.alerts.get(h.name) ?? [];
  const down = alerts.find((a) => a.name === 'NodeDown');
  const signals: Found[] = [];
  if (supervision && inMaintenance(h)) {
    signals.push(maintenanceSignal(r.details.get(h.name), r.now));
  }
  if (down !== undefined) signals.push(alertSignal(down, 'Node down', r.active));
  const check = supervision ? checkSignal(h, r.errors.get(h.name)) : null;
  if (check !== null) signals.push(check);
  for (const a of alerts) if (a !== down) signals.push(alertSignal(a, a.name, r.active));
  const slurm = isStale(input, 'slurm') ? null : slurmSignal(h);
  if (slurm !== null) signals.push(slurm);
  return signals;
}

/** A node of a cause: its place in the inventory, the signal that names it, the others. */
interface Node {
  host: Host;
  index: number;
  signal: Signal;
  others: Raw[];
  maintenance: Item['maintenance'];
}

/**
 * The racks a group names: the share of every inventory host of the rack, whatever its type, in
 * the group, strictly above `percent`. In the order the group's nodes meet them.
 */
function namingRacks(nodes: Node[], rackSize: Map<string, number>, percent: number): string[] {
  const inGroup = new Map<string, number>();
  for (const { host } of nodes) {
    // A host with no rack is in none.
    if (host.rack !== '') inGroup.set(host.rack, (inGroup.get(host.rack) ?? 0) + 1);
  }
  return [...inGroup]
    .filter(([rack, count]) => count * 100 > percent * rackSize.get(rack)!)
    .map(([rack]) => rack);
}

function titlesOf(s: Signal, racks: string[]): [title: string, publicTitle: string] {
  if (racks.length === 0) return [s.label, s.publicLabel];
  const list = racks.join(', ');
  if (s.cause === 'alert:NodeDown') {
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
          order: orderOf(others.find((o) => o.also === label)!.cause),
        });
    }
  }
  return [...found.values()]
    .sort((a, b) => b.count - a.count || a.order - b.order || (a.label < b.label ? -1 : 1))
    .map(({ label, count }) => ({ label, count }));
}

/** One item from a group of nodes of one cause, the earliest first. */
function itemOf(group: Node[], rackSize: Map<string, number>, config: OperationsConfig): Item {
  const first = group[0];
  const nodes = [...group].sort((a, b) => a.index - b.index);
  const hosts = nodes.map((n) => n.host.name);
  const { cause } = first.signal;
  const maintenance = first.maintenance;
  // Planned work is never a storm: the rule names issues only, taken or not.
  const racks = maintenance === null ? namingRacks(nodes, rackSize, config.stormRackPercent) : [];
  const named = new Set(racks);
  const [title, publicTitle] = titlesOf(first.signal, racks);
  const ends = nodes.map((n) => n.signal.silencedUntil);
  return {
    key: `${cause}@${hosts[0]}`,
    cause,
    kind: maintenance === null ? 'issue' : 'maintenance',
    title,
    publicTitle,
    chip: first.signal.chip,
    rank: first.signal.rank,
    hosts,
    racks,
    outside: racks.length === 0 ? 0 : nodes.filter((n) => !named.has(n.host.rack)).length,
    start: first.signal.at,
    signals: new Map(nodes.map((n) => [n.host.name, n.signal])),
    also: alsoOf(nodes),
    // Silenced while every node is, until the first of their silences ends.
    silencedUntil: ends.every((e): e is number => e !== null) ? Math.min(...ends) : null,
    maintenance,
  };
}

/**
 * The items of the snapshot. `details` are the host details of the nodes in maintenance; the
 * board gives the first-seen times of the signals with no time of their own, the snapshot's time
 * standing in for one not seen yet (a viewer's board has none). Ordered by rank, then the oldest.
 */
export function itemsOf(
  snapshot: Snapshot,
  board: Board,
  details: ReadonlyMap<string, HostDetail>,
  config: OperationsConfig
): Item[] {
  const r = readsOf(snapshot, details);
  const rackSize = new Map<string, number>();
  const byCause = new Map<string, Node[]>();
  snapshot.hosts.forEach((host, index) => {
    rackSize.set(host.rack, (rackSize.get(host.rack) ?? 0) + 1);
    const [first, ...others] = signalsOf(host, r);
    if (first === undefined) return;
    const { maintenance = null, ...raw } = first;
    const at = raw.at ?? board.firstSeen.get(`${host.name}|${raw.cause}`) ?? snapshot.now;
    const node: Node = {
      host,
      index,
      signal: { ...raw, host: host.name, at },
      others,
      maintenance,
    };
    const nodes = byCause.get(raw.cause);
    if (nodes === undefined) byCause.set(raw.cause, [node]);
    else nodes.push(node);
  });

  // The storm rule: the window is anchored on the group's first node, not chained, so a slow
  // cascade does not become one row.
  const span = config.stormWindowMin * MINUTE;
  const items: Item[] = [];
  for (const nodes of byCause.values()) {
    nodes.sort((a, b) => a.signal.at - b.signal.at || a.index - b.index);
    let group: Node[] = [];
    for (const node of nodes) {
      if (group.length > 0 && node.signal.at - group[0].signal.at > span) {
        items.push(itemOf(group, rackSize, config));
        group = [];
      }
      group.push(node);
    }
    items.push(itemOf(group, rackSize, config));
  }
  return items.sort((a, b) => a.rank - b.rank || a.start - b.start || (a.key < b.key ? -1 : 1));
}

/**
 * The `<host>|<cause>` keys of the signals with no time of their own, sorted: what the UI sends
 * the store for their first-seen times.
 */
export function untimedKeys(snapshot: Snapshot): string[] {
  // A maintenance always has its time: the details do not change the keys.
  const r = readsOf(snapshot, new Map());
  const keys: string[] = [];
  for (const h of snapshot.hosts) {
    for (const s of signalsOf(h, r)) if (s.at === null) keys.push(`${h.name}|${s.cause}`);
  }
  return keys.sort();
}

/** The item a node is in: one at most, so `?issue=<node>` finds it after any regrouping. */
export function itemOfHost(items: readonly Item[], host: string): Item | undefined {
  return items.find((i) => i.hosts.includes(host));
}

/** The firing alerts with no `host` label: about no node, so in no item. */
export function hostlessFiring(snapshot: Snapshot): number {
  return snapshot.alerts.filter((a) => a.host === null && a.state === 'firing').length;
}
