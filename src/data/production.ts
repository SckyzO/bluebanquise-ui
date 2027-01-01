// A node's production state, from what its packs say, and the one rule for a pack that says
// nothing fresh of it; when the host left production, and from that state its steps back. The host
// page reads them for its card, Now for its maintenances, the actions for what they record.
import { PACK_NAMES } from './actionNames';
import {
  checkLabel,
  checksOfError,
  checksOfReason,
  nothingFailed,
  notCheckedCount,
} from './checks';
import { hasOwnEvents } from './hostEvents';
import { joinNames } from './joinNames';
import type {
  Alert,
  ClusterEvent,
  Host,
  HostDetail,
  Maintenance,
  PackId,
  ProbeResult,
  ReadState,
  Removed,
  Snapshot,
} from './model';
import { noDataText, refusalText, STORE_NAME, waitingForRecord } from './noData';
import { holds } from './normalize/parts';
import { isInstalled } from './packs';
import { SLURM_LOOKS } from './slurmLooks';
import { supervisionReason } from './slurmReason';

/** What the host page reads about one host: its own alerts and events only. */
export interface HostInput {
  detail: HostDetail;
  alerts: Alert[];
  events: ClusterEvent[];
  sources: Snapshot['sources'];
  /**
   * Whether the alerts answered, and when: the tile of Alertmanager waits for its silences too. And
   * whether Slurm gave its nodes: its tile has an age from a summary that names none.
   */
  reads: Pick<Snapshot['reads'], 'alerts' | 'slurmSummary'>;
  /** The snapshot's time, ms: how old a record is reads against it, never the wall clock. */
  now: number;
}

/**
 * What the production rules read of a host: its summary, and the time of each pack's data. Narrow
 * on purpose, so a page that holds a `Host` and no detail (Now) can ask them too. Without `reads`,
 * a summary of Slurm that names no host reads as one that does not list this one.
 */
export type ProductionInput = {
  detail: Pick<HostDetail, 'host'>;
  sources: Snapshot['sources'];
  reads?: Pick<Snapshot['reads'], 'slurmSummary'>;
};

/** What a rule reads of a host's whole detail, with the time of each pack's data. */
export type HostDetailInput = Pick<HostInput, 'detail' | 'sources'> &
  Pick<ProductionInput, 'reads'>;

/**
 * The time of what a pack last said of the host, else why there is none: Supervision has never
 * probed it, or does not watch it. null while the pack has not answered.
 */
export type LastData = number | 'neverProbed' | 'notWatched' | null;

export type Production =
  | { state: 'in' }
  | { state: 'out'; toHandle: number }
  /** `pack` is the one whose silence leaves it unknown; null when no pack speaks of the host. */
  | { state: 'unknown'; pack: 'supervision' | 'slurm' | null };

/**
 * A pack says nothing fresh of the host: it answers `unknown` for it (its data is older than three
 * refresh periods), or it never answered, so a tile with asOf 0 and, but for Supervision, no key on
 * the host. A Slurm that never answered, or whose summary names no host yet, is stale on every host:
 * nothing tells its nodes apart. A pack the site does not have is never stale, nor is a Supervision
 * that calls the host unknown since its last pass could check no probe.
 */
export function isStale({ detail, sources, reads }: ProductionInput, pack: PackId): boolean {
  if (!isInstalled(sources[pack])) return false;
  if (pack === 'slurm' && reads?.slurmSummary.asOf === null) return true;
  if (pack === 'supervision' && detail.host.noneChecked) return false;
  return detail.host.packs[pack] === 'unknown' || sources[pack].asOf === 0;
}

/** The part of an event that says which error it is, or that one was acknowledged. */
type ErrorEvent = Pick<ClusterEvent, 'ts' | 'src' | 'kind' | 'text'>;

/** When the host's latched error was written: its newest Supervision error, null when none is left. */
export function latchedAt(events: readonly ErrorEvent[]): number | null {
  const errors = events.filter((e) => e.kind === 'Error' && e.src === 'supervision');
  return errors.length === 0 ? null : Math.max(...errors.map((e) => e.ts));
}

/** Slurm holds the node out: draining, or down. */
export function slurmOut(host: Host): boolean {
  return host.slurm === 'drain' || host.slurm === 'down';
}

/**
 * Whether fresh Slurm data says that jobs still run on the host, which it drains. The list of the
 * jobs may have none on it, but no line may then say that none runs.
 */
export const saysDraining = (input: ProductionInput): boolean =>
  input.detail.host.draining && !isStale(input, 'slurm');

/**
 * Slurm stores a drain reason as `[<user>] <reason>`; one with no brackets has no author, unless it
 * is Supervision's.
 */
export function slurmReasonParts(reason: string): { by: string | null; reason: string } {
  const checks = supervisionReason(reason);
  if (checks !== null) return { by: 'supervision', reason: checks };
  const match = /^\[([^\]]+)\]\s*(.*)$/s.exec(reason);
  return match === null ? { by: null, reason } : { by: match[1]!, reason: match[2]! };
}

/** Supervision says maintenance: the one test of it, for the pill's count and the to-do card's steps. */
export function inMaintenance(host: Host): boolean {
  return host.packs.supervision === 'maintenance';
}

/**
 * What follows "in maintenance", less what Supervision does not say: " since 09:30 UTC by jdoe",
 * " by jdoe", or nothing.
 */
export function maintenanceTail(
  { since, by }: Pick<Maintenance, 'since' | 'by'>,
  when: (t: number) => string
): string {
  return `${since === null ? '' : ` since ${when(since)}`}${by === '' ? '' : ` by ${by}`}`;
}

/**
 * How many hosts a live site reads for Now: those in maintenance, the first by name, two requests
 * each, then in the places left those in error, one each.
 */
export const MAINTENANCE_MAX = 100;

/**
 * The states that have an item in the Actions menu: a latched error, a Slurm drain or down, a
 * maintenance. A pack with no fresh data counts nothing: its state is unknown.
 */
export function toHandle(input: ProductionInput): number {
  const { host } = input.detail;
  let n = 0;
  if (!isStale(input, 'supervision')) {
    if (host.latched) n++;
    if (inMaintenance(host)) n++;
  }
  if (!isStale(input, 'slurm') && slurmOut(host)) n++;
  return n;
}

/** Operation is not part of it: a host powered off fails its SSH check, so Supervision says it. */
export function productionOf(input: ProductionInput): Production {
  const { packs } = input.detail.host;
  const watched = isInstalled(input.sources.supervision);
  const out = (pack: 'supervision' | 'slurm') =>
    !isStale(input, pack) && (packs[pack] === 'maintenance' || packs[pack] === 'error');
  if (out('supervision') || out('slurm')) return { state: 'out', toHandle: toHandle(input) };
  // Supervision vouches for every host: stale, or silent on this one, the state is unknown.
  if (watched && (isStale(input, 'supervision') || packs.supervision !== 'ok')) {
    return { state: 'unknown', pack: 'supervision' };
  }
  // A host that fresh Slurm data does not list is not a Slurm node.
  if (isStale(input, 'slurm')) return { state: 'unknown', pack: 'slurm' };
  // On a site without Supervision, Slurm alone tells, and only of its nodes.
  if (!watched && packs.slurm === undefined) return { state: 'unknown', pack: null };
  return { state: 'in' };
}

/**
 * When the host left production: the earliest of the maintenance's `since`, `slurmReasonAt` of a
 * drain or a down, and the newest Supervision `Error` event while the host is out of production,
 * acknowledged or not: acknowledging must not move the start. A new error later moves it forward.
 * A pack with no fresh data says nothing. null when none is known.
 */
export function leftProductionAt(input: HostInput): number | null {
  const { host, supervision } = input.detail;
  const marks: number[] = [];
  if (!isStale(input, 'supervision')) {
    const since = supervision?.maintenance?.since ?? null;
    if (inMaintenance(host) && since !== null) marks.push(since);
    const errorAt = productionOf(input).state === 'out' ? latchedAt(input.events) : null;
    if (errorAt !== null) marks.push(errorAt);
  }
  const drained = slurmOut(host);
  if (drained && !isStale(input, 'slurm') && host.slurmReasonAt !== null) {
    marks.push(host.slurmReasonAt);
  }
  return marks.length === 0 ? null : Math.min(...marks);
}

type Listed = Pick<Host, 'packs'>;

/** A 404 of one route of a host that the summary lists says nothing of that: the summary wins. */
const notWatched = ({ packs }: Listed, { failure }: ReadState) =>
  failure?.kind === 'absent' && packs.supervision === undefined;

/**
 * The time of what a pack says of the host, fresh or not: Supervision's last pass on it, as
 * Supervision has no read time of its own, else the time of the pack's data.
 */
export function dataAt({ detail, sources, reads }: HostDetailInput, pack: PackId): LastData {
  if (pack === 'supervision') {
    if (detail.supervision !== null) return detail.supervision.lastProbe ?? 'neverProbed';
    return notWatched(detail.host, detail.reads.supervision) ? 'notWatched' : null;
  }
  if (pack === 'slurm' && reads?.slurmSummary.asOf === null) return null;
  return sources[pack].asOf || null;
}

const NOT_WATCHED = 'Supervision does not watch this host';
const noDataFrom = (name: string) => `No data yet from ${name}`;

/**
 * Why there is nothing of what Supervision says of the host, in the place of it: `read` is the read
 * of it that gave nothing.
 */
export function noHostDataText(host: Listed, read: ReadState): string {
  if (notWatched(host, read)) return NOT_WATCHED;
  const { failure } = read;
  // The message of a 404 says that the pack does not have the host, which its summary lists.
  if (!holds(failure) || failure.unsure || failure.kind === 'absent') {
    return noDataFrom(PACK_NAMES.supervision);
  }
  return refusalText(failure, PACK_NAMES.supervision) ?? failure.message;
}

/** What says nothing of the host for want of fresh data: a pack, or BBUI's store. */
export type StaleSource = PackId | 'store';

export const staleName = (source: StaleSource): string =>
  source === 'store' ? STORE_NAME : PACK_NAMES[source];

/**
 * What a stale pack leaves of the host, in the words the verdict's why line and the host tiles share:
 * "Never probed", "No data yet from Slurm", "No fresh data from Slurm since 10:02 UTC", "No fresh
 * data from Supervision, last pass at 09:40 UTC". The reason's prefill puts the pack first (`title`):
 * "Supervision: never probed", "Slurm: no data yet", "Slurm: no fresh data since 10:02 UTC".
 */
export function noFreshData(
  pack: StaleSource,
  since: LastData,
  when: (t: number) => string,
  form: 'sentence' | 'title' = 'sentence'
): string {
  const name = staleName(pack);
  const title = form === 'title';
  if (since === null) return title ? `${name}: no data yet` : noDataFrom(name);
  if (since === 'neverProbed') return title ? `${name}: never probed` : 'Never probed';
  if (since === 'notWatched') return title ? `${name}: does not watch this host` : NOT_WATCHED;
  const at = pack === 'supervision' ? `, last pass at ${when(since)}` : ` since ${when(since)}`;
  return title ? `${name}: no fresh data${at}` : `No fresh data from ${name}${at}`;
}

/**
 * Why a pack with no fresh data says nothing of the host. With nothing of what Supervision says of
 * it, the read that gave nothing says why: "Your account cannot read Supervision." So does the
 * store's. A Supervision whose last pass could check no probe has fresh data: it says that.
 */
export function staleText(
  { host, supervision, reads }: HostDetail,
  { pack, since }: { pack: StaleSource; since: LastData },
  when: (t: number) => string
): string {
  if (pack === 'store') return noDataText({ read: reads.store, source: STORE_NAME });
  if (pack === 'supervision' && supervision === null) {
    return noHostDataText(host, reads.supervision);
  }
  return pack === 'supervision' && host.noneChecked
    ? notCheckedCount(host.notChecked)
    : noFreshData(pack, since, when);
}

export type StepId = 'drain' | 'record' | 'probe' | 'ack' | 'endMaint' | 'resume';

/** What the record step reads: a note on the host, or a logbook entry. */
export interface ProductionRecord {
  kind: 'note' | 'logbook';
  text: string;
  by: string;
  at: number;
  /** Who removed its text, which is then empty: the record still counts. */
  removed: Removed | null;
}

export interface ProductionStep {
  id: StepId;
  state: 'done' | 'todo' | 'blocked' | 'unknown' | 'failed';
  /** Why a blocked step cannot be done yet. */
  blockedBy?: string;
  /** It is blocked by a wait that ends by itself: a run that sent the step waits for it. */
  waits?: true;
  /** What says nothing of the host for an unknown step, and the time of its last data. */
  stale?: { pack: Exclude<StaleSource, 'operation'>; since: LastData };
  /** The record step once done: the record that did it. */
  record?: ProductionRecord;
  /** The probe step failed: the checks the last pass found failing. */
  failing?: ProbeResult[];
  /**
   * The probe step, to do or done: what the last pass, which ended at `at`, could not check.
   * `eventsUnread` when only the host's events, which have not come yet, keep the step to do.
   */
  notChecked?: { probes: ProbeResult[]; at: number; eventsUnread?: true };
  /**
   * What a step to do waits for: a record, when no start time is known; a check of the probes that
   * stopped the host, or that failed when they were last checked.
   */
  hint?: string;
}

/** With no start time known, how old a record may be and still do the record step: 7 days. */
export const RECORD_WINDOW_MS = 7 * 24 * 3600 * 1000;
const NO_START_TIME =
  'No start time is known: a note or logbook entry from the last 7 days counts.';
const ONCE_CHECKED = 'Once the probe is checked.';
/** The Slurm states of a node that takes jobs. */
export const SLURM_UP = ['idle', 'mix', 'alloc'];

/**
 * The newest record, note or logbook entry, at or after `leftProductionAt`. When it is null, one
 * from the last `RECORD_WINDOW_MS`: an old note left from another repair must not do the record step. A note
 * and an entry written in the same ms: the note.
 */
export function productionRecord(input: HostInput): ProductionRecord | null {
  const left = leftProductionAt(input) ?? input.now - RECORD_WINDOW_MS;
  const { notes, logbook } = input.detail.store;
  const records: ProductionRecord[] = [
    ...notes.map(({ text, by, at, removed }) => ({ kind: 'note' as const, text, by, at, removed })),
    ...logbook.map(({ text, by, at, removed }) => ({
      kind: 'logbook' as const,
      text,
      by,
      at,
      removed,
    })),
  ];
  let newest: ProductionRecord | null = null;
  for (const record of records) {
    if (record.at < left) continue;
    if (newest === null || record.at > newest.at) newest = record;
  }
  return newest;
}

/** A host Supervision watches, or one it has said nothing fresh of: then it may well watch it. */
function hasSupervisionStep(input: HostInput): boolean {
  if (!isInstalled(input.sources.supervision)) return false;
  return input.detail.host.packs.supervision !== undefined || isStale(input, 'supervision');
}

/**
 * Every one of `ids` that the list has is done: what a step waits for. A step that is not there
 * blocks nothing.
 */
export function noneLeft(steps: readonly ProductionStep[], ...ids: StepId[]): boolean {
  return steps.every((s) => !ids.includes(s.id) || s.state === 'done');
}

/** A node Slurm lists, or whose Slurm says nothing fresh: then it may well be one. */
function hasSlurmStep(input: HostInput): boolean {
  if (!isInstalled(input.sources.slurm)) return false;
  return input.detail.host.slurm !== null || isStale(input, 'slurm');
}

/**
 * What the Supervision events of a host say of its probes that the last pass could not check. One
 * holds it back when it is in the latched error, or in one from the last `RECORD_WINDOW_MS` before
 * the host was taken out, or since; so does an error that BBUI cannot read, and the drain that
 * Supervision sent for that probe, whose time Slurm may have lost. So does a probe that failed when
 * it was last checked, however long ago: `failedLast` has those. No event says it of a failure seen
 * in a maintenance, or while the host was already in error. `stoppedBy` has those that
 * stopped it, as far as BBUI can tell: of that drain, of the latched error, or of one that nobody
 * had acknowledged when the host was taken out. The host's page and the simulated planner share it.
 */
export function uncheckedErrors({
  events,
  notChecked,
  latched,
  slurmReason,
  outSince,
  now,
}: {
  events: readonly ErrorEvent[];
  notChecked: readonly Pick<ProbeResult, 'id' | 'lastChecked'>[];
  latched: boolean;
  /** Why Slurm holds it out, empty when it does not. */
  slurmReason: string;
  /** When its maintenance began, and when Slurm got its reason: null for one it is not in, or not known. */
  outSince: readonly (number | null)[];
  now: number;
}): { waits: boolean; stoppedBy: string[]; failedLast: string[] } {
  // The latest that the host can have been taken out: now, when no start is known.
  const outAt = Math.min(now, ...outSince.filter((t) => t !== null));
  const own = events.filter((e) => e.src === 'supervision');
  const newest = latched ? latchedAt(own) : null;
  const errors = own.filter(
    (e) => e.kind === 'Error' && (e.ts === newest || e.ts >= outAt - RECORD_WINDOW_MS)
  );
  const isOfThisOutage = ({ ts }: ErrorEvent) =>
    ts === newest ||
    ts >= outAt ||
    !own.some((e) => e.kind === 'Acknowledge' && e.ts >= ts && e.ts < outAt);
  const drainedFor = checksOfReason(slurmReason);
  const namedIn = (list: ErrorEvent[]) => {
    const checks = new Set([...drainedFor, ...list.flatMap((e) => checksOfError(e.text))]);
    return notChecked.map((p) => p.id).filter((id) => checks.has(id));
  };
  const failedLast = notChecked.filter((p) => p.lastChecked?.ok === false).map((p) => p.id);
  return {
    waits:
      failedLast.length > 0 ||
      namedIn(errors).length > 0 ||
      errors.some((e) => checksOfError(e.text).length === 0),
    stoppedBy: namedIn(errors.filter(isOfThisOutage)),
    failedLast,
  };
}

/**
 * Whether one of these probes, which the last pass could not check, holds the host
 * (`uncheckedErrors`). So do events that BBUI has not read: `eventsUnread` when only those still to
 * come hold it. `hint` names the probes that stopped the host, else those whose last result is a
 * failure.
 */
function recheckOf(
  { detail, sources, reads, events, now }: HostInput,
  notChecked: readonly ProbeResult[]
): { waits: boolean; hint?: string; eventsUnread?: true } {
  const { host, supervision } = detail;
  const { latched } = host;
  const maintained = inMaintenance(host);
  const drained = slurmOut(host);
  // A Slurm with no fresh data may well hold it.
  const held = latched || maintained || drained || isStale({ detail, sources, reads }, 'slurm');
  if (notChecked.length === 0 || !held) return { waits: false };

  const { waits, stoppedBy, failedLast } = uncheckedErrors({
    events,
    notChecked,
    latched,
    slurmReason: drained ? host.slurmReason : '',
    outSince: [
      maintained ? (supervision?.maintenance?.since ?? null) : null,
      drained ? host.slurmReasonAt : null,
    ],
    now,
  });
  if (stoppedBy.length > 0) {
    const them = stoppedBy.length === 1 ? 'it' : 'them';
    return {
      waits: true,
      hint: `${joinNames(stoppedBy.map(checkLabel))} stopped this host, and the last pass did not check ${them}.`,
    };
  }
  if (failedLast.length > 0) {
    const [they, them] = failedLast.length === 1 ? ['it was', 'it'] : ['they were', 'them'];
    return {
      waits: true,
      hint: `${joinNames(failedLast.map(checkLabel))} failed when ${they} last checked, and the last pass did not check ${them}.`,
    };
  }
  if (waits) return { waits };
  const { asOf, failure } = detail.reads.events;
  // The events it had say nothing of an error since then.
  if (hasOwnEvents(detail) && !holds(failure)) {
    return { waits: latched && latchedAt(events) === null };
  }
  return { waits: true, ...(asOf === null && failure === null && { eventsUnread: true }) };
}

/**
 * The steps of the way back, each computed from the state: done when its target holds. Drain, the
 * record, the probes, the acknowledge, the end of maintenance and Resume, less what the host does
 * not have: Drain and Resume outside Slurm, the three in the middle where Supervision does not
 * watch the host. Neither Drain nor the record gates another step.
 */
export function productionSteps(input: HostInput): ProductionStep[] {
  const { host, supervision } = input.detail;
  const record = productionRecord(input);
  const steps: ProductionStep[] = [];

  // A step on a pack with no fresh data, or on a host that Supervision has not given yet, is
  // unknown: not done, not blocked.
  const unknown = (id: StepId, pack: 'supervision' | 'slurm'): ProductionStep | null =>
    isStale(input, pack) || (pack === 'supervision' && supervision === null)
      ? { id, state: 'unknown', stale: { pack, since: dataAt(input, pack) } }
      : null;

  if (hasSlurmStep(input)) {
    // A node that is resuming takes no job either.
    const out = slurmOut(host) || host.slurm === 'resuming';
    steps.push(unknown('drain', 'slurm') ?? { id: 'drain', state: out ? 'done' : 'todo' });
  }

  steps.push(
    // Nothing read is not nothing written.
    waitingForRecord(input.detail) !== null
      ? { id: 'record', state: 'unknown', stale: { pack: 'store', since: null } }
      : record !== null
        ? { id: 'record', state: 'done', record }
        : {
            id: 'record',
            state: 'todo',
            ...(leftProductionAt(input) === null ? { hint: NO_START_TIME } : {}),
          }
  );

  // Whether what keeps the probe step to do is a probe that was not checked, and nothing else.
  let onlyNotChecked = false;
  if (hasSupervisionStep(input)) {
    // Nothing read passes nothing.
    const { probes, lastProbe } = supervision ?? { probes: [], lastProbe: null };
    const notChecked = probes.filter((p) => p.notChecked);
    const { waits, hint, eventsUnread } = recheckOf(input, notChecked);
    const allows = nothingFailed(probes);
    // A pass from before the repair proves nothing: from before the record.
    const counts = lastProbe !== null && lastProbe > (record?.at ?? -Infinity);
    const failing = probes.filter((p) => p.ok === false);
    const isOldFailure = !counts && failing.length > 0;
    const unchecked =
      lastProbe === null || notChecked.length === 0 || isOldFailure
        ? {}
        : {
            notChecked: {
              probes: notChecked,
              at: lastProbe,
              ...(allows && counts && eventsUnread && { eventsUnread }),
            },
          };
    steps.push(
      unknown('probe', 'supervision') ??
        (allows && !waits && counts
          ? { id: 'probe', state: 'done', ...unchecked }
          : counts && failing.length > 0
            ? { id: 'probe', state: 'failed', failing }
            : {
                id: 'probe',
                state: 'todo',
                ...unchecked,
                ...(hint !== undefined && !isOldFailure && { hint }),
              })
    );

    onlyNotChecked =
      (waits || notChecked.length === probes.length) &&
      notChecked.length > 0 &&
      probes.every((p) => p.ok === true || p.notChecked);
    // A pass may do nothing for the step while no probe fails: one was not checked, or it is too old
    // to count, which any new pass ends.
    const why =
      failing.length > 0 || notChecked.length === 0
        ? { blockedBy: 'Probes still fail: acknowledge once they pass.' }
        : onlyNotChecked
          ? { blockedBy: ONCE_CHECKED }
          : {};

    steps.push(
      unknown('ack', 'supervision') ??
        (!host.latched
          ? { id: 'ack', state: 'done' }
          : noneLeft(steps, 'probe')
            ? { id: 'ack', state: 'todo' }
            : { id: 'ack', state: 'blocked', ...why })
    );

    steps.push(
      unknown('endMaint', 'supervision') ??
        (!inMaintenance(host)
          ? { id: 'endMaint', state: 'done' }
          : noneLeft(steps, 'probe', 'ack')
            ? { id: 'endMaint', state: 'todo' }
            : {
                id: 'endMaint',
                state: 'blocked',
                blockedBy:
                  'Once the probes pass and the error is acknowledged: the loop takes the host back at once.',
              })
    );
  }

  if (hasSlurmStep(input)) {
    const clear = noneLeft(steps, 'probe', 'ack', 'endMaint');
    const isProbeAlone = onlyNotChecked && noneLeft(steps, 'ack', 'endMaint');
    steps.push(
      unknown('resume', 'slurm') ??
        // Resumed already: Slurm refuses a second one.
        (host.slurm === 'resuming'
          ? {
              id: 'resume',
              state: 'blocked',
              blockedBy: `${SLURM_LOOKS.resuming.text}.`,
              waits: true,
            }
          : clear
            ? host.slurm !== null && SLURM_UP.includes(host.slurm)
              ? { id: 'resume', state: 'done' }
              : { id: 'resume', state: 'todo' }
            : {
                id: 'resume',
                state: 'blocked',
                blockedBy: isProbeAlone ? ONCE_CHECKED : 'Once Supervision is clear.',
              })
    );
  }
  return steps;
}

/**
 * An alert that holds a claim, for the host page and the demo: one that fires, silenced, inhibited or
 * neither. A silence or an inhibition mutes the alert, not the problem. Only a pending alert does not
 * hold one (a resolved one is gone from the list). The worker of a live site counts it too: when
 * Prometheus restarts, its old alerts wait again (server/worker/reads.ts).
 */
export const holdsClaim = (alert: Pick<Alert, 'state'>): boolean => alert.state !== 'pending';
