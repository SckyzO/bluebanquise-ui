// The domain model the screens read. Every time is in milliseconds since 1970; refresh periods
// stay in seconds, as the packs give them.
import type { HostCheck } from './hostServices';
import type { LogLevel } from './logLevels';
import type { JournalChip } from './journalKinds';
import type { PlanKind } from './plans';
import type { PackState } from './wire';

/** Power as Operation reads it from the BMC; `bmc` is a BMC that does not answer. */
export type PowerState = 'on' | 'off' | 'bmc' | 'unknown';

/**
 * Slurm node state; `drain` is drained or draining. `resuming` is a node just resumed whose slurmd has
 * not answered yet.
 */
export type SlurmState = 'idle' | 'mix' | 'alloc' | 'resuming' | 'drain' | 'down';

export type PackId = 'supervision' | 'operation' | 'slurm';

export type FailureKind =
  /** No connection, a timeout, a proxy that says so (502, 503, 504). */
  | 'down'
  /** 400 or 422: the question is wrong, not the tool. */
  | 'rejected'
  /** 403. */
  | 'refused'
  /** 404. */
  | 'absent'
  /** Not JSON, not the shape expected, or a 500: something answered. */
  | 'unreadable';

export type ReadFailure = {
  kind: FailureKind;
  message: string;
  /** Since when it gives no data, in ms: its last answer, or the first question that failed. */
  since: number;
  /**
   * How many in a row, silences, 404s and the other refusals apart. One followed by a long wait
   * counts for two (live/poller.ts).
   */
  count: number;
  /** A pack's 401 to a login that BBUI accepts: `down`, as no answer is, but the pack is there. */
  refusedLogin: boolean;
  /**
   * Whether it holds only since reads were not sent, while another one of the pack has the pack left
   * alone: that says nothing of what this one would have answered.
   */
  unasked?: boolean;
  /**
   * There once BBUI itself was what failed, since the last answer: since when the tool is silent on
   * its own, in ms, or null while that is not known, until its second failure.
   */
  toolSince?: number | null;
  /** Whether BBUI, which failed, answers again, and nobody knows of the tool yet. */
  unsure?: true;
  /** Whether BBUI answered with an error of its own, which `message` gives. */
  bbuiError?: true;
};

/**
 * The reads whose silence a screen or the feed has to tell from an empty answer. `board` is the
 * team's board in BBUI's store.
 */
export type ReadId =
  | 'inventory'
  | 'alerts'
  | 'silences'
  | 'pending'
  | 'jobs'
  | 'supervisionSummary'
  | 'operationSummary'
  | 'slurmSummary'
  | 'supervisionHosts'
  | 'slurmHosts'
  | 'operationJobs'
  | 'slurmJobs'
  | 'audit'
  | 'board';

/**
 * `asOf` is the time of the last answer, null until the first. `failure` is there from the first
 * failure in a row: `holds` (normalize/parts.ts) says whether it counts yet. A pack's lone 404
 * after an answer leaves both as they were (`confirmAbsent`, live/poller.ts).
 */
export type ReadState = { asOf: number | null; failure: ReadFailure | null };

/** One source: see `Snapshot.sources`. */
export type SourceTile = {
  /** What the summary of a pack says: Slurm's says there that it cannot read Slurm. Empty for a tool. */
  text: string;
  asOf: number;
  /** null for a pack that never answered: its summary gives it. */
  refresh: number | null;
  /** The failure that holds and began first, null when there is none. */
  failure: ReadFailure | null;
  /**
   * The time that the states of a pack's hosts are judged at, when it is not the snapshot's: what
   * leaves them out, or says that they are old, goes by it. Not the age that a screen shows.
   */
  judgedAt?: number;
};

export type SourceId =
  'supervision' | 'operation' | 'slurm' | 'alertmanager' | 'prometheus' | 'loki';

export interface Host {
  name: string;
  /** Function group (`fn_compute`…): the map groups hosts by it. */
  group: string;
  /**
   * The name its rack is shown by, which no other rack has: "r05". null when the inventory does not
   * say, as for `hw` and `os`.
   */
  rack: string | null;
  /** The group of its rack, by its full name: `rack_r05`. */
  rackGroup: string | null;
  /** The name its island is shown by, which no other island has: "Island 2", "Iceberg 2". */
  island: string | null;
  /** Hardware group (`hw_…`). */
  hw: string | null;
  /** OS group (`os_…`). */
  os: string | null;
  /** What each pack says, keyed by pack name; a pack with no opinion on the host has no key. */
  packs: Record<string, PackState>;
  /** Federated state of `packs` (rules.fedState), without those that do not answer (isLeftOut). */
  fed: PackState;
  /** An error under maintenance (rules.hasHiddenError). */
  hiddenError: boolean;
  /** A Supervision error not acknowledged yet. */
  latched: boolean;
  /** The checks that failed at Supervision's last pass, in the pack's order, by their id. */
  failed: string[];
  /**
   * The probes that Supervision's last pass ran and could not check, by their id: neither passed nor
   * failed. Empty when the site does not say.
   */
  notChecked: string[];
  /**
   * Supervision has fresh data of the host and still calls it unknown: its last pass could check no
   * probe. `packs` alone would read as old data.
   */
  noneChecked: boolean;
  /** Supervision's summary says that it has never probed the host. */
  neverProbed: boolean;
  power: PowerState;
  /** null when the host is not a Slurm node. */
  slurm: SlurmState | null;
  /** Slurm still runs jobs on the node it drains: true with `slurm: 'drain'` only. */
  draining: boolean;
  /** Slurm hears nothing from the node it drains: true with `slurm: 'drain'` only. */
  notResponding: boolean;
  /**
   * Why Slurm keeps the node out of production, as it stores it; empty when it is not. Without what
   * Slurm adds to the reason of a node it loses.
   */
  slurmReason: string;
  /** When Slurm set that reason, null when it does not say, or has written another time over it. */
  slurmReasonAt: number | null;
  /** The Slurm partitions the node belongs to, in the order the pack gives them; empty when it is not a Slurm node. */
  partitions: string[];
}

/** A host as the BlueBanquise inventory describes it: null is what it does not say. */
export interface InventoryHost {
  name: string;
  /** Function, hardware and OS groups (`fn_compute`, `hw_…`, `os_…`). */
  group: string;
  hw: string | null;
  os: string | null;
  /** As in `Host`, with the group of the rack. */
  rack: string | null;
  rackGroup: string | null;
  island: string | null;
  ip: string | null;
  /** null for a host without InfiniBand. */
  ibIp: string | null;
  bmcIp: string | null;
  /**
   * The network interfaces by name, in the inventory's order, `ip` empty for one with no address:
   * absent when nothing names them.
   */
  interfaces?: { name: string; ip: string }[];
  /**
   * The GPU names of `hw_specs.gpu`, or on a live site the model of each GPU that Prometheus saw
   * in 7 days: `[]` for none, absent when the inventory does not say.
   */
  gpus?: string[];
}

/** The series of one GPU of a host, by its `gpu` index. */
export interface GpuSeries {
  gpu: number;
  series: Series;
}

/** One GPU of a host: what it is, and its numbers now. `null` is a number with no sample. */
export interface HostGpu {
  index: number;
  model: string;
  busId: string;
  /** °C. */
  temperature: number | null;
  memoryTemperature: number | null;
  /** Percent. */
  utilization: number | null;
  memoryUsedBytes: number | null;
  memoryCapacityBytes: number | null;
  powerW: number | null;
  smClockMHz: number | null;
  /** The last Xid, 0 for none. */
  xid: number | null;
  /** The increase over the range. */
  pcieReplays: number | null;
  /** The increase over the range. */
  energyKWh: number | null;
}

/** What the prefix of an inventory group's name says it is. */
export type GroupKind = 'function' | 'hardware' | 'os' | 'custom';

/** A setting merged from the groups of a host: its value, its group and the values that lost. */
export interface Setting<T> {
  value: T;
  /** null for the role's default. */
  group: string | null;
  /** In merge order. */
  overrides: { group: string; value: T }[];
}

/** What Supervision checks on a host, merged from its groups. */
export interface ProbeConfig {
  /** The host's groups that set checks, in merge order, with the supervised hosts of each. */
  groups: { name: string; kind: GroupKind; hosts: number }[];
  /** By name, as a pass runs them, the gate and the drift check apart. */
  probes: { id: string; args: Setting<string> }[];
  /** The pack's own SSH check runs first. */
  gate: boolean;
  driftCheck: Setting<boolean>;
  /** null when no group sets one. */
  onFail: Setting<string> | null;
  sshUser: Setting<string>;
}

/** What one inventory group sets, before any merge. null is "not set by this group". */
export interface ProbeGroup {
  name: string;
  kind: GroupKind;
  /** The supervised hosts of the group. */
  hosts: string[];
  /** In the order written; empty `args` for no argument. */
  probes: { id: string; args: string }[];
  driftCheck: boolean | null;
  onFail: string | null;
  sshUser: string | null;
}

/**
 * A power or boot action of the Operation pack, as the Operation screens name it. `on`, `off` and
 * `reset` are the pack's `power` action; `pxe`, `disk` and `bios` its `boot` action, the device of
 * the next boot.
 */
export const POWER_ACTIONS = ['on', 'off', 'reset', 'pxe', 'disk', 'bios'] as const;
export type PowerAction = (typeof POWER_ACTIONS)[number];

/** A line of a conman console log. `tone` is what the line looks like: null for a plain one. */
export interface ConsoleLine {
  /** The same for the same line from one read to the next: never used again for another. */
  id: number;
  text: string;
  tone: 'dim' | 'ok' | 'err' | null;
}

/** What a reader has of a console log, the oldest line first. */
export type ConsoleRead = {
  lines: ConsoleLine[];
  /** The time of the last answer, one that brought no text included. null until the first. */
  asOf: number | null;
  failure: ReadFailure | null;
};

/** A time series: `t` in ms since 1970, oldest point first. */
export interface Series {
  /** The `__name__` of the result: empty for an expression, whose result has none. */
  name: string;
  points: { t: number; v: number }[];
}

/** One Supervision probe of a host, as its last pass left it. */
export interface ProbeResult {
  id: string;
  /** What the UI calls the check, from `checkLabel`. */
  label: string;
  args: string;
  /**
   * null when nothing says: the host was never probed, its last pass did not run the probe, or the
   * probe could not check (`notChecked`).
   */
  ok: boolean | null;
  /** The probe ran and could not check, its Prometheus being silent for one: `ok` is null. */
  notChecked: boolean;
  /**
   * For a probe that could not check: what it found when it last could, and when (null for a time
   * that cannot be read). Absent when its pack does not say.
   */
  lastChecked?: { ok: boolean; at: number | null };
  /** What the probe printed when it failed or could not check; empty otherwise. */
  output: string;
  /** The drift check only: it failed before it compared anything, and `output` says why. */
  notCompared?: true;
}

/** Who removed the text of an entry. */
export interface Removed {
  by: string;
  /** When, in ms. */
  at: number;
  /** null for a viewer. */
  reason: string | null;
}

/** A note on hosts, kept by BBUI's own store. */
export interface HostNote {
  id: string;
  /** The nodes it was written on: one note on several nodes shows on each of them. */
  hosts: string[];
  /** Empty once removed, and for a viewer. */
  text: string;
  /** null while the text is there. */
  removed: Removed | null;
  /** Who wrote it. */
  by: string;
  /** When, in ms. */
  at: number;
}

/** Who is on a host, kept by BBUI's own store. */
export interface HostClaim {
  by: string;
  /** Since when, in ms. */
  since: number;
}

/** A repair in a node's logbook: the part, serial and ticket are null when there are none. */
export interface LogbookEntry {
  id: string;
  /** Empty once removed, and for a viewer. */
  text: string;
  /** null while the text is there. */
  removed: Removed | null;
  part: string | null;
  serial: string | null;
  ticket: string | null;
  /** Who wrote it. */
  by: string;
  /** When, in ms. */
  at: number;
}

/** What BBUI keeps about a host. */
export interface HostStore {
  /** Newest first. */
  notes: HostNote[];
  /** null when nobody is on the host. */
  claim: HostClaim | null;
  /** Newest first. */
  logbook: LogbookEntry[];
}

/** A claim of BBUI's store: the nodes one user took together, by one "Assign to me". */
export interface Claim {
  id: string;
  hosts: string[];
  by: string;
  /** Since when, in ms. */
  since: number;
}

/** A planned maintenance. Times in ms, node sets expanded. */
export interface Plan {
  id: string;
  kind: PlanKind;
  hosts: string[];
  /** null for a viewer. */
  reason: string | null;
  drainAt: number;
  startsAt: number;
  endsAt: number;
  assignee: string;
  /** Its author. */
  by: string;
  /** When it was made, in ms. */
  at: number;
  /** `waiting`: its drain or its start was missed. */
  state: 'scheduled' | 'waiting' | 'running' | 'ended' | 'held' | 'cancelled';
  /** The nodes not brought back, or that a step failed on; empty otherwise. */
  held: string[];
  /** The nodes that its drain took, whatever became of them since; null until its drain has run. */
  drained: string[] | null;
  /** The nodes that it put in maintenance, whatever became of them since. */
  maintained: string[];
  /** The nodes that one of its steps failed on, on the way out or back. */
  failed: string[];
}

/** Whether BBUI runs the plans now. */
export interface PlanRunner {
  /** Whether one of its servers does; null when it cannot say. */
  running: boolean | null;
  /** Why its account on the packs cannot be used, and since when, in ms; null while it can. */
  fault: { why: string; since: number } | null;
}

/** A journal entry as the board gives it. */
export interface BoardEntry {
  id: string;
  /** `note`, `logbook`, `action`, `claim` or `plan` today; a kind the client does not know is kept. */
  kind: string;
  hosts: string[];
  /**
   * The action's name, or the claim's event; null for a note or a logbook entry, and for a viewer
   * when the action's name is not one of BBUI's own.
   */
  action: string | null;
  by: string;
  /** When, in ms. */
  at: number;
  /** End maintenance and Resume: when the nodes left production, in ms; null when unknown. */
  outSince: number | null;
  /** null for a viewer, and for a text that was removed. */
  text: string | null;
}

/** What the board of BBUI's store gives the user: what Now, the news and the Overview tiles read. */
export interface Board {
  /** Goes up with every write to the store, the store's own included. */
  revision: number;
  /** The claims as the wire lists them: the screens read `claimByHost`. */
  claims: Claim[];
  /** The claim that holds each host held. */
  claimByHost: ReadonlyMap<string, Claim>;
  /** Scheduled, waiting and running plans, and those that ended, were held or cancelled in 7 days. */
  plans: Plan[];
  /** `lastVisit`: the user's last "Mark as seen", in ms; null when there is none. */
  me: { user: string; lastVisit: number | null };
  /**
   * By host: the newest entry on it in the last 7 days, but for the removal of a text. The entry's
   * `hosts` are the nodes it is the newest on, not its whole set.
   */
  lastUpdates: ReadonlyMap<string, BoardEntry>;
  /** The returns to production since the earlier of today and the last visit, newest first. */
  back: (BoardEntry & { title: string | null })[];
  /** What others wrote since the last visit, or in the last 24 hours with none. */
  sinceLastVisit: { notes: number; maintenances: number };
  /** By `<host>|<cause>`: when BBUI first saw a signal that has no time of its own, in ms. */
  firstSeen: ReadonlyMap<string, number>;
}

/** What was done through BBUI: an entry of the journal. */
export interface JournalEntry {
  id: string;
  /**
   * `note`, `logbook`, `action`, `claim`, `plan` or `removal` today; a kind the client does not
   * know is kept.
   */
  kind: string;
  /** Empty for an action on no host. */
  hosts: string[];
  /**
   * The action's name, the claim's event, or what a removal removed; null for a note or a logbook
   * entry.
   */
  action: string | null;
  /** Empty for an action that asked none, and once removed. */
  text: string;
  /** null while the text is there. */
  removed: Removed | null;
  part: string | null;
  serial: string | null;
  ticket: string | null;
  /** A power change sent in batches: how many; null for an entry that was not. */
  batches: number | null;
  /** Who wrote it. */
  by: string;
  /** When, in ms. */
  at: number;
}

/** A page of the journal, newest first. */
export interface JournalPage {
  entries: JournalEntry[];
  /** The entries found, all pages. */
  total: number;
  /** The authors of the entries in the window, sorted. */
  authors: string[];
}

/** The thread of an issue: the entries on its nodes since it started, oldest first. */
export interface JournalThread {
  entries: JournalEntry[];
  /** True when older entries were left out: the thread holds the 200 newest. */
  more: boolean;
}

/** What the Journal tab asks the store. */
export interface JournalQuery {
  /** Looked for in the text, part, serial, ticket and author, in any case; or a node of the set. */
  text: string;
  chip: JournalChip | null;
  /** An entry whose set holds one of them; none filters nothing. A group sends its hosts. */
  hosts: string[];
  by: string | null;
  /** The entries of that plan only; null filters nothing. */
  plan: string | null;
  /** The window opens at this time, in ms: since <= at. */
  since: number;
  offset: number;
  limit: number;
}

/** A maintenance, as Supervision tells it: `since` is null, `by` or `reason` empty, when it does not. */
export type Maintenance = { since: number | null; by: string; reason: string };

/** What the host page reads beyond the snapshot, in parts that can each be missing. */
export interface HostDetail {
  status: 'ready';
  host: Host;
  inventory: InventoryHost;
  /** null until the pack has answered, and for a host it does not watch. */
  supervision: {
    /** End of the last probe pass, null when the host was never probed. */
    lastProbe: number | null;
    /**
     * An error waits for an acknowledge, as this answer says. The pages read the `latched` of the
     * `host` above, which a live site settles between this and its lists (live/latched.ts).
     */
    latched: boolean;
    /**
     * The checks of `config`, SSH gate first, drift check last when the host has it. Those of the
     * last pass, in that order, without it.
     */
    probes: ProbeResult[];
    /**
     * What the last pass said of the system services, with the arguments it had then: `probes` has
     * those of `config`, which may be newer. Absent when it did not run their check.
     */
    services?: HostCheck;
    /** null when the site does not give it. */
    config: ProbeConfig | null;
    /** null when the host is not in maintenance. */
    maintenance: Maintenance | null;
  } | null;
  /** What the packs' own routes say of this host, and on a live site their audit, newest first. */
  events: ClusterEvent[];
  /**
   * What BBUI's own store keeps about the host. Before the read of the host answers, the claim its
   * board gives and no entry: `reads.store` tells that from none.
   */
  store: HostStore;
  reads: Record<'supervision' | 'events' | 'config' | 'inventory' | 'store', ReadState>;
}

/** `loading` until the host list answers; null for a host it does not have. */
export type HostRead = HostDetail | { status: 'loading' } | null;

export interface Alert {
  /** Alertmanager fingerprint. */
  fp: string;
  name: string;
  severity: 'critical' | 'warning' | 'info';
  host: string | null;
  rack?: string;
  summary: string;
  since: number;
  state: 'firing' | 'pending' | 'silenced' | 'inhibited';
  /**
   * The ids of the silences Alertmanager says hold it. The normalizer always sets it, empty when
   * none does; an alert a test builds by hand may leave it out.
   */
  silencedBy?: string[];
  /** The `fp` of the alerts Alertmanager says inhibit it. Empty or left out when none does. */
  inhibitedBy?: string[];
  /** Every label, as Alertmanager or Prometheus gives them: what the site's matchers read. */
  labels: Record<string, string>;
}

/** An alert rule of Prometheus. */
export interface AlertRule {
  name: string;
  /** Read as an alert's: missing or unknown is warning. */
  severity: Alert['severity'];
  query: string;
  forMs: number;
  keepFiringMs: number;
  /** False until Prometheus has evaluated it, as after a restart: no alert then proves nothing. */
  evaluated: boolean;
  /** Why Prometheus could not evaluate it the last time, else null. */
  error: string | null;
  /** The query split in two when it has the simple form (normalize/rules.ts), else null. */
  condition: { measure: string; op: '<' | '<=' | '>' | '>=' | '==' | '!='; value: number } | null;
  /** The site ignores every alert of this rule, by its name and the labels it sets. */
  ignored: boolean;
}

export type RuleCondition = NonNullable<AlertRule['condition']>;

/** An alert as Prometheus holds it, pending or firing. */
export interface RuleAlert {
  name: string;
  severity: Alert['severity'];
  host: string | null;
  state: 'pending' | 'firing';
  activeAt: number;
  /** When the condition ended, for an alert `keep_firing_for` holds; else null. */
  keepFiringSince: number | null;
  /** The site ignores it: `Snapshot.alerts` does not have it. */
  ignored: boolean;
  /** Every label, as Prometheus gives them: what tells apart two alerts with no host. */
  labels: Record<string, string>;
}

/** An Alertmanager silence. */
export interface Silence {
  id: string;
  matchers: { name: string; value: string; isRegex: boolean; isEqual: boolean }[];
  /** null for a viewer, as `comment` is. */
  createdBy: string | null;
  comment: string | null;
  startsAt: number;
  endsAt: number;
  state: 'active' | 'pending' | 'expired';
}

/** What a notification says of services: they gave nothing, nothing BBUI can read, or answer again. */
export type ServiceNews = { ids: SourceId[]; state: 'silent' | 'unreadable' | 'back' };

/** What the notification bell lists, newest first. */
export interface Notification {
  /** Unique, and the same for the same notification from one snapshot to the next. */
  id: string;
  ts: number;
  /**
   * An alert (Alertmanager), the result of a pack job, or services, or BBUI itself, that stop
   * answering or answer again. `forViewer` (feed.ts) says what a viewer gets of them.
   */
  kind: 'alert' | 'job' | 'service' | 'bbui';
  tone: 'ok' | 'warn' | 'err' | 'brand';
  title: string;
  body: string;
  /** The pack job it reports, as it ended: a pack lists its newest jobs only. Null for the others. */
  job: ActionJob | null;
  /** The services it tells of. Null for the others. */
  service: ServiceNews | null;
  /** How many alerts it tells of, 0 for the others. */
  count: number;
  /**
   * The alert on the Alerts page, or its list of these alerts; the Overview for services. Null for a
   * job, which has no page, and for BBUI, which has nothing more to show.
   */
  href: string | null;
}

export interface LogLine {
  /** Unique in a Loki answer, and the same for the same line from one answer to the next. */
  id: string;
  ts: number;
  /** From the labels of the stream that the site names, null when it does not have one. */
  host: string | null;
  unit: string | null;
  /** Null too for a level that `logLevelOf` does not know. */
  level: LogLevel | null;
  text: string;
}

export interface SlurmJob {
  id: number;
  name: string;
  user: string;
  account: string;
  partition: string;
  /** Node set of the allocation, empty for a pending job. */
  nodes: string;
  cpus: number | null;
  /** null when Slurm does not know it yet. */
  start: number | null;
  submit: number | null;
  reason: string;
}

export interface ClusterEvent {
  /** Unique, and the same for the same event from one read to the next. */
  id: string;
  ts: number;
  /** null for an event on many hosts or on the cluster. */
  host: string | null;
  src: SourceId;
  kind:
    | 'Error'
    | 'Action'
    | 'Acknowledge'
    | 'MaintenanceStart'
    | 'MaintenanceEnd'
    | 'Note'
    | 'Firing'
    | 'Resolved'
    | 'AUDIT';
  text: string;
  /** Who did it; the pack or the tool for an automatic event. */
  user: string;
  /** Of an AUDIT line alone. */
  audit?: {
    action: string;
    accepted: boolean;
    /** Those of the site, none for a request a pack refused outright. */
    hosts: string[];
    /** The words of the pack. */
    message: string;
    /** The job that the request started, as the message begins with it: an `ActionJob.id`. */
    jobId: string | null;
  };
}

/**
 * An action run by a pack on hosts. A pack gives the results when the job ends, all at once:
 * Operation and Slurm one per host, while a probe job of Supervision is one host, whose state and
 * message are the result.
 */
export interface ActionJob {
  id: string;
  pack: Extract<SourceId, 'supervision' | 'operation' | 'slurm'>;
  action: string;
  hosts: string[];
  by: string;
  reason: string;
  state: 'running' | 'success' | 'failed';
  /** The pack's words on the whole job: why, when it ended with no result per host. */
  message: string;
  started: number;
  ended: number | null;
  /** Hosts with a result: 0 until the job ends, for a job of a real pack. */
  done: number;
  results: Record<string, { ok: boolean; detail: string }>;
}

/** A time when BBUI itself gives no good answer: nothing is known of the services meanwhile. */
export type BbuiOutage = {
  /** Its last good answer, or the first question that failed, in ms. */
  since: number;
  /** When a question to it was last seen to fail. */
  failedAt: number;
  /** Whether it does answer each question, with an error of its own. */
  onlyErrors: boolean;
};

/** The checks of a host that fail in Supervision's list, and whether its pass is the older one. */
export interface OtherPass {
  failed: string[];
  isOlder: boolean;
}

/** Everything a screen reads, one new object per tick. */
export interface Snapshot {
  now: number;
  /** Only on a live site, where the page reads through BBUI. null while it answers. */
  bbui: BbuiOutage | null;
  hosts: Host[];
  /**
   * By name, the hosts that Supervision's list tells of another pass than its summary does. Not in
   * `hosts`, which would be new at every pass though nothing changes.
   */
  otherPasses: ReadonlyMap<string, OtherPass>;
  /** What the inventory says of each of these hosts, in the same order. */
  inventory: readonly InventoryHost[];
  /**
   * One tile per source: its state, the time of its data (0 when it never answered), and its
   * refresh period in seconds, as rules.isStale takes it. `version` is null when the source does
   * not give it.
   */
  sources: Record<SourceId, SourceTile>;
  reads: Record<ReadId, ReadState>;
  /** Whether what `reads.audit` gave may lack the oldest actions of the last 24 h. */
  auditCut: boolean;
  alerts: Alert[];
  /** What Prometheus says is pending or firing, whatever Alertmanager has of it. */
  ruleAlerts: RuleAlert[];
  /** Firing in Prometheus for more than 2 minutes, and unknown to Alertmanager. */
  unreached: { name: string; host: string | null }[];
  /** Every silence Alertmanager keeps, expired ones included. */
  silences: Silence[];
  jobs: { running: SlurmJob[]; pending: SlurmJob[] };
  /**
   * How many of them there are, as the text of Slurm's summary says: every role reads it. null while
   * it does not say.
   */
  jobCounts: { running: number; pending: number } | null;
  /** The events of the packs and the audit trail, with the alert transitions (data/feed.ts). */
  events: ClusterEvent[];
  actions: ActionJob[];
  /** Newest first, at most 40 (data/feed.ts). */
  notifications: Notification[];
  /** BBUI's own store, as its board gives it to the user: the same object until it changes. */
  board: Board;
}

/** How many alerts fired in the hour that ends at `end`. */
export interface AlertsHour {
  end: number;
  /** Null when nothing says that Prometheus ran in that hour. */
  counts: Record<Alert['severity'], number> | null;
}
