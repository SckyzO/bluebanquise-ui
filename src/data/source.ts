// Where the screens read their data: a DataSource, given by a provider and read through hooks.
// The screens never know which implementation feeds them.
import type { EndedKey } from '../store/firstSeen';
import {
  createContext,
  createElement,
  useContext,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import type { ProbeScripts, ProbeTest } from './checks';
import type { LogCounts } from './logLevels';
import type { LogCountQuery, LogQuery } from './logQuery';
import type {
  AlertRule,
  AlertsHour,
  ConsoleRead,
  GpuSeries,
  HostGpu,
  HostRead,
  JournalPage,
  JournalQuery,
  JournalThread,
  LogLine,
  PlanRunner,
  PowerAction,
  ProbeGroup,
  Series,
  Snapshot,
} from './model';
import type { Part } from './normalize/parts';
import type { PlanInput } from './plans';
import type { GpuMetric, GpuRangeQuery, RangeMetric, RangeQuery } from './range';
import type { ActionRecord } from './runAction';
import type { JobsDay } from './servicesDay';
import type { StorageFree, StorageUse } from './storage';
import type { RuleLine } from './thresholds';
import type { ProbeQuery, TrialNow, TrialPast } from './trial';
import type { BbuiLogbookPost } from './wire';

/** What a user may do in BBUI: a viewer reads states and names, an operator acts, an admin configures. */
export type StoreRole = 'viewer' | 'operator' | 'admin';

/** Who is logged in, as far as the store reads it. Phase 2's server reads it from the session. */
export interface Identity {
  user: string;
  role: StoreRole;
}

/**
 * The actions the screens can run, each by a user (`user`, who the audit trail names). `hosts` are
 * host names. A text is a reason: one line of at most 1000 characters. An action answers in the
 * call, unlike a write to the store (`StoreActions`). It throws, and changes nothing, for an unknown
 * host (or one the pack does not manage), an empty set, or a text the packs would refuse; one the
 * pack refuses on a host (not latched, already in maintenance…) fails that host in its job. Each
 * gives the id of the job it started, one of `Snapshot.actions`; each pack brings its actions with
 * its simulation.
 */
export interface Actions {
  /** Supervision: acknowledge the latched errors of the hosts. */
  ack(hosts: string[], reason: string, user: string): string;
  /** Supervision: put the hosts in maintenance. */
  maintStart(hosts: string[], reason: string, user: string): string;
  /** Supervision: take the hosts out of maintenance. */
  maintStop(hosts: string[], reason: string, user: string): string;
  /** Supervision: probe the hosts now; the job ends when the last host is probed. */
  probe(hosts: string[], user: string): string;
  /**
   * Slurm: drain the nodes, one every 160 ms. `reason` is one line of at most 200 characters once
   * "[<user>] " is counted, not starting with "-"; Slurm stores it as `[<user>] <reason>`. Throws,
   * and changes nothing, for a host that is not a Slurm node, or a node a running Slurm job holds.
   */
  drain(hosts: string[], reason: string, user: string): string;
  /** Slurm: put the nodes back in production, ending drain and down. */
  resume(hosts: string[], user: string): string;
  /**
   * Operation: power the hosts on, off or reset, or set the device of their next boot, 16 hosts
   * every 1.3 s. Powering off a Slurm node ends its jobs and marks it down unless drained. A BMC
   * that does not answer fails its host. Throws, and changes nothing, for an unknown action, and
   * for a host a running Operation job holds.
   */
  power(hosts: string[], action: PowerAction, user: string): string;
  /**
   * Alertmanager: silence what the matchers say, from now to `endsAt`, with the comment given:
   * `alertname` equal, `hosts` one host (`host="c301"`) or several (`host=~"c301|c302"`, a host in
   * the list, never by prefix); a missing one matches any. An alert is silenced by both, nodes by
   * `hosts` alone. Gives the id of the silence. Throws, and changes nothing, for no matcher, a
   * `hosts` list that names no node whatever the alertname, an `endsAt` that is not a date after
   * now, a blank comment or no user.
   */
  silence(
    s: { alertname?: string; hosts?: string[]; endsAt: number; comment: string },
    user: string
  ): string;
  /** Alertmanager: end a silence now. Throws, and changes nothing, for an unknown or expired one. */
  expireSilence(id: string): void;
}

/**
 * The writes to BBUI's own store, each by a user (`user`). A text is one line of at most 1000
 * characters; a note may have several lines. A write gives a promise, and never throws in the call: it rejects, and changes
 * nothing, for an unknown host or a text the store refuses; on success it publishes a new snapshot,
 * so `useHostDetail` reads again. Whatever the source, that snapshot is published before the promise
 * settles: the screens move the focus on the answer, and must show by then what the write changed.
 * The simulator does the work in the call. They start no pack job, so they are apart from `Actions`
 * and give no job id.
 */
export interface StoreActions {
  /**
   * Adds one note to the hosts, shown on each of them; gives the id of the note. Rejects, and
   * changes nothing, for no host: phase 2's server answers 400.
   */
  addNote(hosts: string[], text: string, user: string): Promise<string>;
  /** Records an action sent through `act`, as a journal entry; gives the id of the entry. */
  recordAction(record: ActionRecord, user: string): Promise<string>;
  /**
   * The user takes the hosts nobody holds, and with `takeOver` the other users' too: one claim for
   * them all. The user's own stay as they are. Gives the hosts taken; none writes nothing.
   */
  claim(hosts: string[], user: string, takeOver: boolean): Promise<string[]>;
  /**
   * The user lets go of their hosts among these; a claim left with no host ends. Rejects when the
   * user holds none of them: phase 2's server answers 409.
   */
  release(hosts: string[], user: string): Promise<void>;
  /** The user has read what is new: their last visit is now, which it gives. */
  markRead(user: string): Promise<number>;
  /**
   * The keys (`<host>|<cause>`) of the signals shown that have no time of their own, seen at `at`:
   * the store keeps the first time of each, until it is among the `ended`, whose failure is over.
   * `heldOnly`: it keeps those it has, and takes no new one. A
   * viewer's report changes nothing (phase 2: 403).
   */
  reportFirstSeen(
    at: number,
    keys: string[],
    ended?: EndedKey[],
    heldOnly?: boolean
  ): Promise<void>;
  /**
   * `POST /api/v1/plans`: plans a maintenance by `user`, its author; gives the id of the plan. Rejects,
   * and changes nothing, for no node, an unknown one, a text or a window the checks refuse (phase 2's
   * server answers 400 or 404), or a node another plan holds in that window (409).
   */
  plan(input: PlanInput, user: string): Promise<string>;
  /**
   * `POST /api/v1/plans/<id>/cancel`: cancels a scheduled or waiting plan, with the reason typed.
   * Rejects, and changes nothing, for an unknown plan (404), a reason the store refuses (400), or a
   * plan in another state (409).
   */
  cancelPlan(id: string, reason: string, user: string): Promise<void>;
  /**
   * `POST /api/v1/plans/<id>/end`: ends a running plan now, with the reason typed. Rejects, and
   * changes nothing, for an unknown plan (404), a reason the store refuses (400), or a plan that is
   * not running or is already ending (409).
   */
  endPlan(id: string, reason: string, user: string): Promise<void>;
  /**
   * `POST /api/v1/plans/<id>/start`: a waiting plan runs now what it missed, and keeps its end.
   * Rejects, and changes nothing, for an unknown plan (404), or a plan that is not waiting or whose
   * end has passed (409).
   */
  startPlan(id: string, user: string): Promise<void>;
  /** Adds a logbook entry to a host; gives the id of the entry. */
  addLogbookEntry(host: string, entry: BbuiLogbookPost, user: string): Promise<string>;
  /**
   * Takes the text out of a note or a logbook entry, which stays and says who removed it, when and
   * why. Rejects, and changes nothing, for a user who is not an admin, an unknown entry, a reason
   * the store refuses, or a text removed already.
   */
  removeText(id: string, reason: string, user: string): Promise<void>;
  /**
   * `POST /api/v1/silence-links`: the store expires the silence once none of these nodes is in
   * maintenance, and journals it. Rejects, and changes nothing, for no node, an unknown node or an
   * unknown silence. The board shows no link, so it publishes nothing.
   */
  linkSilence(silenceId: string, hosts: string[]): Promise<void>;
}

/**
 * What a source does beyond reading, and beyond writing in BBUI's store, which every source has. What
 * it cannot serve is absent, whatever the role.
 */
export interface Can {
  /** The actions on the packs. */
  actions: boolean;
  /** Alertmanager's silences. */
  silences: boolean;
  /** Planned maintenances. */
  plans: boolean;
  /** Says how Alertmanager routes: its groups, its waits, its receivers. */
  routing: boolean;
  /** Ends a silence with the maintenance of its nodes. */
  silenceLinks: boolean;
  /**
   * Runs one probe alone (`testProbe`), where Supervision can. Apart from `actions`: a source may do
   * one without the other.
   */
  testProbe: boolean;
}

/** What an action can need of a source; a write to BBUI's store needs nothing of it. */
export type Need = Exclude<keyof Can, 'plans' | 'routing' | 'silenceLinks' | 'testProbe'>;

/** A question that its asker can give up: it then rejects. The simulator answers at once. */
export type Abandonable = { signal?: AbortSignal };

export interface DataSource {
  /** Fixed for the life of the source. */
  readonly can: Can;
  /** Calls `listener` after each change of the snapshot; gives back the unsubscribe function. */
  subscribe(listener: () => void): () => void;
  /** The current snapshot: the same object until the next change, a new one after it. */
  getSnapshot(): Snapshot;
  /** `loading` until the host list has answered, then null for a host it does not have. */
  hostDetail(name: string): HostRead;
  /**
   * Reads these hosts until the returned function is called: all of each for its page, the checks of
   * those whose services the Overview lists, what Now says of those in maintenance, or the events of
   * those in error. A viewer's call reads nothing but, for a page, what BBUI's store keeps of the
   * host, which comes without its texts.
   */
  watchHosts(
    names: readonly string[],
    depth: 'page' | 'services' | 'maintenance' | 'error'
  ): () => void;
  /**
   * Follows a host's console until the returned function is called: `onChange` gets what there is
   * of the log so far after each answer, with the same `lines` when it brought no text, and after
   * each failure. Within this call too when the source has it. Keeps the source running until
   * stopped. A host the source does not know has no log: `onChange` is never called.
   */
  tailConsole(host: string, onChange: (read: ConsoleRead) => void): () => void;
  /**
   * Loki `query_range` over `[now - windowMs, now]`: the newest `limit` lines that match, or the
   * oldest with `oldest`, oldest first either way. A source that keeps less than the window gives
   * what it has.
   */
  queryLogs(q: LogQuery, signal: AbortSignal): Promise<LogLine[]>;
  /**
   * How many lines of the window match, by level. Heavy for Loki on a large cluster: it reads them
   * all. With `limitMs`, a question that takes it longer is given up, with a `ReadError` that is
   * `late`.
   */
  countLogs(q: LogCountQuery, signal: AbortSignal, limitMs?: number): Promise<LogCounts>;
  /**
   * Follows a query: calls `onLines` with the lines that match and reach the source after this
   * call. It may give lines that `queryLogs` gave too, never the same one twice itself. `more`:
   * lines were left out of this delivery, its oldest. `windowMs`, `limit` and `oldest` do not apply.
   * A delivery is oldest first but may hold a line older than one already sent, one that came late.
   * It goes on after a failure: `onError` says why it waits, then takes null once it goes again.
   * `onMissing`: lines written between these two times may be in neither, and `queryLogs` gives those
   * that the source has by now. It can be called again, for the same outage too.
   * Keeps the source running until stopped; gives back the function that stops it.
   */
  tailLogs(
    q: LogQuery,
    on: {
      onLines(lines: LogLine[], more: boolean): void;
      onError(message: string | null): void;
      onMissing?(gap: { from: number; to: number }): void;
    }
  ): () => void;
  /** The names of the units, sorted. */
  queryLogUnits(signal: AbortSignal): Promise<string[]>;
  /**
   * How often a metric can have a new point, in ms: the shortest wait between two questions about
   * it. Fixed for the life of the source.
   */
  refreshMs(metric: RangeMetric | GpuMetric): number;
  /**
   * Prometheus `query_range` for one series: the cluster power, or a metric of one host, over
   * `(start, end]` on the multiples of `stepMs`. A source with less history than asked for gives
   * what it has, or a generated past, as the simulator does. Rejects an unknown host, once the
   * inventory has answered, and with the message of Prometheus when it refuses the query.
   */
  queryRange(q: RangeQuery & Abandonable): Promise<Series>;
  /**
   * One `query_range` for a chart of the GPUs: one series per GPU of the host, by `gpu`. Rejects
   * an unknown host.
   */
  queryGpuRange(q: GpuRangeQuery & Abandonable): Promise<GpuSeries[]>;
  /**
   * The GPUs of a host and their numbers at `end`: one `GET /api/v1/query` per number of the GPUs
   * table (dcgm-exporter's families, see `GpuNowWire`), the increases over `(start, end]`. Empty
   * for a host with no GPU or that does not answer. A query that fails leaves its number null, and
   * all of them reject. Rejects an unknown host.
   */
  queryGpus(q: { host: string; start: number; end: number } & Abandonable): Promise<HostGpu[]>;
  /**
   * Prometheus' `GET /api/v1/rules`: its alert rules. They are read while someone subscribes, and
   * the last answer is kept. `get` gives the same object until the next answer or failure.
   * `refresh` reads them now, for those who subscribe.
   */
  readonly rules: {
    subscribe(listener: () => void): () => void;
    get(): Part<AlertRule[]>;
    refresh(): void;
  };
  /**
   * The selectors, among those of `lines`, that have a sample of the host over
   * `(end - rangeMs, end]`: one `GET /api/v1/query` for each. Rejects an unknown host, and when one
   * of them fails.
   */
  queryCovered(
    q: { host: string; lines: RuleLine[]; rangeMs: number; end: number } & Abandonable
  ): Promise<ReadonlySet<string>>;
  /**
   * How many alerts fired in each of the 24 hours before `end`, the oldest first: one
   * `query_range` on Prometheus's own ALERTS. Rejects with its message when it refuses.
   */
  queryAlertsDay(q: { end: number } & Abandonable): Promise<AlertsHour[]>;
  /**
   * Whether each of these scrape jobs was up in the 48 half hours before `end`: one `query_range`
   * for them all. A job with no series in that time is not in the answer. Rejects with the message
   * of Prometheus when it refuses.
   */
  queryServicesDay(q: { jobs: string[]; end: number } & Abandonable): Promise<JobsDay>;
  /**
   * How full the file systems of the site were over the 7 days before `end`, a point an hour: one
   * `query_range` with the site's `kpis.storageUsed`. Rejects with the message of Prometheus when it
   * refuses, and on a site without this expression.
   */
  queryStorageUsed(q: { end: number } & Abandonable): Promise<StorageUse>;
  /** The bytes left of each at `end`: one `query` with the site's `kpis.storageFree`. As above. */
  queryStorageFree(q: { end: number } & Abandonable): Promise<StorageFree>;
  /**
   * What a probe on `query` would read at `end` on each of `hosts`: one `GET /api/v1/query`, with the
   * query as it was typed. Rejects with a `TrialRefused` when it does not give one value for each
   * host, and when Prometheus refuses it, with its message in a `ReadError` that is `rejected` or
   * `answered`.
   */
  queryTrial(q: { query: string; hosts: string[]; end: number } & Abandonable): Promise<TrialNow>;
  /**
   * What it would have read over the 7 days before `end`, a point every 30 minutes, and the passes
   * that would have failed. `label` is the one of `queryTrial`. Rejects when a part of it fails.
   */
  queryTrialPast(
    q: ProbeQuery & { hosts: string[]; label: string; end: number } & Abandonable
  ): Promise<TrialPast>;
  /**
   * `POST /api/v1/journal/search`: a page of what was done through BBUI, newest first. Rejects for a
   * viewer, who reads no free text (phase 2: 403).
   */
  queryJournal(q: JournalQuery & Abandonable): Promise<JournalPage>;
  /**
   * `POST /api/v1/thread/search`: the entries on those nodes since then, the 200 newest, oldest
   * first; `more` when older ones were left out. Rejects for a viewer (phase 2: 403).
   */
  queryThread(hosts: string[], since: number, signal?: AbortSignal): Promise<JournalThread>;
  /** `GET /api/v1/status`: whether BBUI runs the plans now. Every role may ask. */
  queryPlanRunner(signal: AbortSignal): Promise<PlanRunner>;
  /**
   * `GET /webui/supervision/api/groups`: what each inventory group sets, in the order written.
   * Rejects for a viewer, as the route needs the operator level (phase 2: 403).
   */
  queryProbeGroups(): Promise<ProbeGroup[]>;
  /**
   * `GET /webui/supervision/api/probes`: the probe scripts installed on the management host. Rejects
   * for a viewer, as the route needs the operator level (phase 2: 403), and with an `absent`
   * `ReadError` on a site whose Supervision does not have the route.
   */
  queryProbeScripts(): Promise<ProbeScripts>;
  /**
   * `POST /webui/supervision/api/hosts/<host>/test`: runs one installed script on a host, once, with
   * these arguments, and gives its result when it ends. Supervision keeps nothing of it: no event, no
   * action, and the last pass as it was. No action of `Actions` either: it has no job in the snapshot
   * and no entry in the journal. Rejects for a viewer, an unknown host, a script that is not
   * installed, arguments the script cannot take, and where `can.testProbe` is false.
   */
  testProbe(q: { host: string; probe: string; args: string } & Abandonable): Promise<ProbeTest>;
  /**
   * The zone of the Times preference (`undefined`: the browser's own). The board's `today` is
   * midnight there, as phase 2's client sends `?today=`.
   */
  setTimeZone(timeZone: string | undefined): void;
  act: Actions;
  store: StoreActions;
}

const SourceContext = createContext<DataSource | null>(null);

export function DataSourceProvider({
  source,
  children,
}: {
  source: DataSource;
  children?: ReactNode;
}) {
  return createElement(SourceContext, { value: source }, children);
}

/** The data source itself, for the hooks that open their own query (the logs). */
export function useSource(): DataSource {
  const source = useContext(SourceContext);
  if (source === null) throw new Error('The data hooks must be used inside a DataSourceProvider');
  return source;
}

// getSnapshot for one selection: computed once per snapshot, so it gives the same value until the
// next change, as useSyncExternalStore requires. An equal value (Object.is) is kept as it was.
function selection<T>(source: DataSource, select: (s: Snapshot) => T): () => T {
  let last: { snapshot: Snapshot; value: T } | null = null;
  return () => {
    const snapshot = source.getSnapshot();
    if (last === null || last.snapshot !== snapshot) {
      const value = select(snapshot);
      last = {
        snapshot,
        value: last !== null && Object.is(last.value, value) ? last.value : value,
      };
    }
    return last.value;
  };
}

/**
 * A part of the snapshot. The component renders again only when that part changes (Object.is),
 * so a tick re-renders only what changed.
 */
export function useSnapshot<T>(select: (s: Snapshot) => T): T {
  const source = useSource();
  const get = useMemo(() => selection(source, select), [source, select]);
  return useSyncExternalStore(source.subscribe, get);
}

/** The whole snapshot, for `useSnapshot`: the component renders again at each change of it. */
export const selectSnapshot = (s: Snapshot) => s;

// The parts of the snapshot that several files read, for `useSnapshot`.
export const selectNow = (s: Snapshot) => s.now;
export const selectHosts = (s: Snapshot) => s.hosts;
export const selectReads = (s: Snapshot) => s.reads;
export const selectJobsRead = (s: Snapshot) => s.reads.jobs;
export const selectSources = (s: Snapshot) => s.sources;
export const selectAlerts = (s: Snapshot) => s.alerts;
export const selectRuleAlerts = (s: Snapshot) => s.ruleAlerts;
export const selectSilences = (s: Snapshot) => s.silences;
export const selectUnreached = (s: Snapshot) => s.unreached;
export const selectActions = (s: Snapshot) => s.actions;
export const selectJobCounts = (s: Snapshot) => s.jobCounts;
export const selectPlans = (s: Snapshot) => s.board.plans;
/** How many hosts the inventory lists; null before it has answered. */
export const selectInventorySize = (s: Snapshot) =>
  s.reads.inventory.asOf === null ? null : s.inventory.length;

/**
 * The detail of a host, read again after each change of the snapshot: the source builds the series
 * on each call, so the page asks once per snapshot, not once per render.
 */
export function useHostDetail(name: string): HostRead {
  const source = useSource();
  const snapshot = useSnapshot(selectSnapshot);
  // `snapshot` is not read: it says the detail may have changed.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => source.hostDetail(name), [source, name, snapshot]);
}
