// What is wrong on a node, one signal a thing: what the packs and Alertmanager say of it. And of the
// signals with no time of their own, the keys whose first-seen times the store keeps, for the pages
// and the worker alike.
import { checkLabel, checkTitle, checksOfError } from './checks';
import { hostEvents } from './hostEvents';
import type { Alert, Board, ClusterEvent, Host, HostDetail, OtherPass, Snapshot } from './model';
import { inMaintenance, isStale, slurmOut, slurmReasonParts } from './production';
import type { EndedKey } from '../store/firstSeen';

/** What a signal, or an item, says on its first line. */
export type Chip = 'Critical' | 'Error' | 'Down' | 'Warning' | 'Info' | 'Drained' | 'Maintenance';

/** One thing wrong on one node, read from a pack or from Alertmanager. */
export interface Signal {
  host: string;
  /**
   * `alert:NodeDown`, `check:ssh_check_dmesg_errors`, `slurm:down:Not responding`,
   * `maint:<by>:<reason>`.
   */
  cause: string;
  /** "Slurm: drained, IB link flapping"; `publicLabel` has no free text: "Slurm: drained". */
  label: string;
  publicLabel: string;
  /** Its name in "Also on these nodes": "Slurm down", "BMC answers". */
  also: string;
  chip: Chip;
  rank: number;
  /** Its own time, else when BBUI first saw it, else the snapshot's. */
  at: number;
  /** `at` is the snapshot's time, standing in for one: none from the packs, none seen yet. */
  atIsFallback: boolean;
  /**
   * When it began, by all that was read, the events of the host among it, null when nobody knows:
   * what an age reads, where `at` groups the nodes.
   */
  since: number | null;
  /** A silenced alert: when the last silence on it ends. */
  silencedUntil: number | null;
  /** An alert's summary, as Alertmanager gives it: "CPU temperature 92 °C"; null for the others. */
  summary: string | null;
  /**
   * The alert that says the node is down, by the site's `alerts.hostDown`: one at most on a node,
   * the most severe. Another alert of the same name can be about something else.
   */
  hostDown: boolean;
}

const BY_SEVERITY: Record<Alert['severity'], { chip: Chip; rank: number }> = {
  critical: { chip: 'Critical', rank: 0 },
  warning: { chip: 'Warning', rank: 2 },
  info: { chip: 'Info', rank: 3 },
};

// A signal before its time is settled: `at` is null when it has none of its own.
export type RawSignal = Omit<Signal, 'host' | 'at' | 'atIsFallback' | 'since'> & {
  at: number | null;
};
type InMaintenance = { by: string; reason: string; since: number };
// A maintenance signal carries who and why.
type Found = RawSignal & { maintenance?: InMaintenance };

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

/** A snapshot, whose board may say the first-seen times alone: the worker reads no other part of it. */
type WithKeys = Omit<Snapshot, 'board'> & { board: Pick<Board, 'firstSeen'> };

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

export function readsOf(
  snapshot: WithKeys,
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

function alertSignal(
  a: Alert,
  hostDown: boolean,
  silenceEnds: ReadonlyMap<string, number>
): RawSignal {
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

export const CHECK = 'check:';
export const LATCHED = `${CHECK}latched`;

/**
 * When a check failed: by the newest Error event, the one that latched the error. An older event
 * that names it is of a failure settled since. Undefined when the newest does not name it.
 */
export const latchedOn = (check: string, errors: readonly SupervisionError[]) => {
  const newest = errors.at(0);
  return newest?.checks.includes(check) ? newest.ts : undefined;
};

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
): RawSignal | null {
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
function slurmSignal(h: Host): RawSignal | null {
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
): RawSignal & { maintenance: InMaintenance } {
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
export function signalsOf(h: Host, r: Reads): Found[] {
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

/**
 * The `<host>|<cause>` keys of the signals with no time of their own, sorted: what the UI sends
 * the store for their first-seen times. It also sends the keys that the board holds for the other
 * checks that fail on a host: one of them names the signal once the first is repaired, and the store
 * drops a key that nobody sends for a day.
 */
export function untimedKeys(snapshot: WithKeys): string[] {
  // A maintenance gets its time with its detail, not from the store: never sent, so the details
  // are not needed here. An alert has its own time, so which one says that a host is down is not
  // either.
  const r = readsOf(snapshot, new Map(), () => false);
  const keys: string[] = [];
  for (const h of snapshot.hosts) {
    const signals = signalsOf(h, r);
    for (const s of signals) {
      if (s.at === null && s.maintenance === undefined) keys.push(`${h.name}|${s.cause}`);
    }
    const first = `${CHECK}${h.failed.at(0)}`;
    if (h.failed.length < 2 || !signals.some(({ cause }) => cause === first)) continue;
    const others = h.failed.slice(1).map((check) => `${h.name}|${CHECK}${check}`);
    keys.push(...others.filter((key) => r.firstSeen.has(key)));
  }
  return keys.sort();
}

// The check a pass runs first: when it fails, the others that go over SSH are not run.
const GATE = 'ssh';

/**
 * Whether Supervision says that the failure of `cause` is over: the check was run, and passed. Only its
 * list says which checks its pass did not run, and `other` is that pass when it is not the summary's.
 */
function isCheckOver(
  h: Host,
  cause: string,
  errors: readonly SupervisionError[],
  isListRead: boolean,
  other: OtherPass | undefined
): boolean {
  const state = h.packs.supervision;
  // Under a maintenance, the checks that fail are not always read.
  if ((state !== 'ok' && state !== 'error') || h.neverProbed) return false;
  if (cause === LATCHED) return !h.latched;
  if (!isListRead || other?.isOlder) return false;
  const id = cause.slice(CHECK.length);
  const failed = [...h.failed, ...(other?.failed ?? [])];
  if (failed.includes(id) || failed.includes(GATE) || h.notChecked.includes(id)) return false;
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
export function endedKeys(snapshot: WithKeys): EndedKey[] {
  const { board, sources, reads, otherPasses, now } = snapshot;
  // Most often there is none, and this runs at every snapshot.
  if (board.firstSeen.size === 0) return [];
  const hosts = new Map(snapshot.hosts.map((h) => [h.name, h]));
  const r = readsOf(snapshot, new Map(), () => false);
  const isListRead = reads.supervisionHosts.asOf !== null;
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
        ? isCheckOver(h, cause, r.errors.get(h.name) ?? [], isListRead, otherPasses.get(h.name))
        : h.slurm !== null && !slurmOut(h);
    if (over) ended.push({ key, at });
  }
  return ended.sort((a, b) => (a.key < b.key ? -1 : 1));
}
