// What the Now tab reads, once per snapshot: the items, the returns of its window, their stages,
// and what the tab says around its table (the sources with no fresh data, what a count of none waits
// for, the alerts about no host).
import { useEffect, useMemo } from 'react';
import { useRole } from '../../app/role';
import { useTimeZone } from '../../app/time';
import { ALERTMANAGER } from '../../components/actions/actionText';
import { freshness } from '../../components/freshness';
import { useConfig } from '../../config';
import { PACK_NAMES } from '../../data/actionNames';
import { startOfDay } from '../../data/day';
import type { Board, Host, HostDetail, PackId, ReadState, Snapshot } from '../../data/model';
import { noDataText, waitingForHosts, waitingForStore } from '../../data/noData';
import { holds } from '../../data/normalize/parts';
import { isInstalled } from '../../data/packs';
import { inMaintenance, MAINTENANCE_MAX } from '../../data/production';
import { isStale } from '../../data/rules';
import { useSnapshot, useSource } from '../../data/source';
import { backRowsOf, hostsInItems } from './backToday';
import { sinceOf } from './handover';
import { hostlessFiring, itemsOf } from './issues';
import type { Missing } from './missing';
import { hasBack } from './params';
import { isNotRead, stagesOf, type Stages, type StagesInput } from './stages';
import type { Item, Stage } from './types';

const selectSnapshot = (s: Snapshot) => s;

/**
 * Whether the hosts in maintenance and those in error are read, two requests and one each on a live
 * site: not for who only counts them, who then has the details that something else has read. A set
 * of names reads those among them alone.
 */
interface Watching {
  watch: boolean | ReadonlySet<string>;
}
const WATCH: Watching = { watch: true };

type NowOptions = [
  kind: StagesInput['window']['kind'],
  groupby: StagesInput['groupby'],
  watching: Watching,
];

/**
 * The details of the hosts that `isRead` picks, a function of the module. Read once per snapshot,
 * as `useHostDetail` does. None without a snapshot.
 */
function useDetails(
  snapshot: Snapshot | null,
  isRead: (h: Host) => boolean,
  depth: 'maintenance' | 'error',
  { watch }: Watching
): ReadonlyMap<string, HostDetail> {
  const source = useSource();
  const hosts = snapshot?.hosts;
  // One string: a snapshot with the same hosts asks for nothing again.
  const names = useMemo(
    () =>
      watch === false || hosts === undefined
        ? ''
        : hosts
            .filter((h) => isRead(h) && (watch === true || watch.has(h.name)))
            .map((h) => h.name)
            .join(' '),
    [hosts, isRead, watch]
  );
  useEffect(() => {
    if (names !== '') return source.watchHosts(names.split(' '), depth);
  }, [source, names, depth]);
  return useMemo(() => {
    const details = new Map<string, HostDetail>();
    for (const host of snapshot?.hosts ?? []) {
      if (!isRead(host)) continue;
      const detail = source.hostDetail(host.name);
      if (detail?.status === 'ready') details.set(host.name, detail);
    }
    return details;
  }, [source, snapshot, isRead]);
}

/**
 * The details of the hosts whose Supervision says maintenance: who started it, why, since when,
 * and their steps back.
 */
export const useMaintenanceDetails = (watching = WATCH) =>
  useDetails(useSnapshot(selectSnapshot), inMaintenance, 'maintenance', watching);

/** Whether Supervision says now that a check of the host fails, or did until an acknowledge. */
const isInError = (h: Host) =>
  h.packs.supervision === 'error' && (h.latched || h.failed.length > 0);

/** The details of the hosts in error: their events, which say when their checks failed. */
export const useErrorDetails = (watching = WATCH) =>
  useDetails(useSnapshot(selectSnapshot), isInError, 'error', watching);

/** A source whose data Now leaves out: since when it has none, null when it never gave any. */
export interface StalePack {
  pack: PackId | 'alertmanager';
  since: number | null;
  /** What it answers in the place of data, when it does answer. */
  why?: string;
}

/** The sources by name, as the notices and the empty counts say them. */
export const NOW_SOURCE_NAMES: Record<StalePack['pack'], string> = {
  ...PACK_NAMES,
  alertmanager: ALERTMANAGER,
};

/** What Now reads of one snapshot: the page reads it once, for the tab, its badge and the news. */
export interface NowData {
  items: Item[];
  stages: Stages;
  board: Board;
  /** The details of the nodes in maintenance: their steps back, which the issue panel reads too. */
  details: ReadonlyMap<string, HostDetail>;
  /** The firing alerts about no host: in no item. 0 until the hosts are known. */
  hostless: number;
  stale: StalePack[];
  /** By stage, what must give fresh data before a count of none can be said. */
  waiting: Waiting;
  /** How many hosts are in maintenance, when that is more than are read; null otherwise. */
  tooMany: number | null;
}

export type Waiting = Partial<Record<Stage, Missing | null>>;

const PACKS: readonly PackId[] = ['supervision', 'operation', 'slurm'];

/** What a source that has never given data answers, while it does answer. */
function neverGave(pack: StalePack['pack'], read: ReadState): StalePack {
  const { failure } = read;
  const answers = failure !== null && failure.kind !== 'down' && holds(failure);
  const why = answers && noDataText({ read, source: NOW_SOURCE_NAMES[pack] });
  return { pack, since: null, ...(why && { why }) };
}

function staleOf({ sources, reads, now }: Snapshot): StalePack[] {
  const packs = PACKS.flatMap((pack): StalePack[] => {
    if (!isInstalled(sources[pack])) return [];
    const read = reads[`${pack}Summary`];
    // At the time its states are judged at: else its notice would stand above what it says is left
    // out.
    const fresh = freshness(sources[pack], sources[pack].judgedAt ?? now);
    // A Slurm that names no node yet has an age, and has given nothing.
    if (fresh === 'none' || read.asOf === null) {
      return [neverGave(pack, read)];
    }
    return fresh === 'ok' ? [] : [{ pack, since: sources[pack].asOf }];
  });
  // Not the age of its tile, which waits for its silences too.
  const { asOf } = reads.alerts;
  const { refresh } = sources.alertmanager;
  if (asOf === null) {
    packs.push(neverGave('alertmanager', reads.alerts));
  } else if (refresh !== null && isStale(asOf, refresh, now)) {
    packs.push({ pack: 'alertmanager', since: asOf });
  }
  return packs;
}

/**
 * What leaves a stage without what it counts. The notices' own list, so that no notice stands above
 * a zero: Now drops what a source said once it is old, which is not that all is well. Detected and
 * Taken wait for the store too, which tells them apart, until its board has answered once: a board
 * that is old keeps its claims. The banner over the page names a store that has gone silent
 * (`isQuiet`), not one that refuses the read.
 */
function waitingOf({ reads }: Snapshot, stale: readonly StalePack[]): Waiting {
  const missing = (pack: StalePack['pack'], read: ReadState): Missing | null => {
    const one = stale.find((s) => s.pack === pack);
    return one === undefined ? null : { read, source: NOW_SOURCE_NAMES[pack], since: one.since };
  };
  const list = waitingForHosts(reads);
  const hosts = list && { ...list, since: null };
  const supervision = missing('supervision', reads.supervisionSummary);
  const issues =
    hosts ??
    missing('alertmanager', reads.alerts) ??
    supervision ??
    missing('slurm', reads.slurmSummary);
  const store = waitingForStore(reads);
  const byStage = issues ?? (store && { ...store, since: null });
  return { detected: byStage, taken: byStage, maintenance: hosts ?? supervision };
}

/**
 * The hosts in maintenance, when there are more than a live site reads: one past them lacks its
 * detail or its record. The page of a host may have read one and not the other.
 */
function tooManyOf(snapshot: Snapshot, details: ReadonlyMap<string, HostDetail>): number | null {
  const names = snapshot.hosts.filter(inMaintenance).map((h) => h.name);
  const past = names.sort().slice(MAINTENANCE_MAX);
  const isLacking = (name: string) => {
    const detail = details.get(name);
    return detail !== undefined && isNotRead(detail);
  };
  return past.some(isLacking) ? names.length : null;
}

/**
 * The Now tab's data. `kind` says where Back today starts: `today` at midnight in the Times zone,
 * `visit` (`?since=visit`) where the news starts, the last visit, else 24 hours back, so the two
 * count the same returns. `groupby` splits the rows by person or rack. `watch`: see
 * `useMaintenanceDetails`.
 */
export function useOperations(
  kind: StagesInput['window']['kind'],
  groupby: StagesInput['groupby'],
  watching = WATCH
): NowData {
  return useNowOf(useSnapshot(selectSnapshot), kind, groupby, watching);
}

/** `useOperations` of a snapshot. Of none, it makes nothing and gives null. */
export function useNowOf(snapshot: Snapshot, ...rest: NowOptions): NowData;
export function useNowOf(snapshot: Snapshot | null, ...rest: NowOptions): NowData | null;
export function useNowOf(
  snapshot: Snapshot | null,
  ...[kind, groupby, watching]: NowOptions
): NowData | null {
  const { can } = useSource();
  const details = useDetails(snapshot, inMaintenance, 'maintenance', watching);
  const inError = useDetails(snapshot, isInError, 'error', watching);
  const {
    operations: config,
    alerts: { hostDown },
  } = useConfig();
  // Operators and admins read the free text; a viewer, states and names.
  const { canRead } = useRole();
  const timeZone = useTimeZone();
  return useMemo(() => {
    if (snapshot === null) return null;
    const { board, now } = snapshot;
    const read = new Map([...details, ...inError]);
    const items = itemsOf(snapshot, board, read, config, hostDown);
    const from = kind === 'visit' ? sinceOf(board, now) : startOfDay(now, timeZone);
    // Where Back cannot be said, no row is of a stage that Now does not list.
    const back = hasBack(can) ? backRowsOf(board, snapshot, hostsInItems(items), from) : [];
    const stages = stagesOf({
      items,
      back,
      board,
      snapshot,
      details,
      config,
      window: { kind, from },
      canRead,
      can,
      groupby,
    });
    const stale = staleOf(snapshot);
    return {
      items,
      stages,
      board,
      details,
      hostless: snapshot.reads.inventory.asOf === null ? 0 : hostlessFiring(snapshot),
      stale,
      waiting: waitingOf(snapshot, stale),
      // A viewer sees who and why of none.
      tooMany: canRead ? tooManyOf(snapshot, details) : null,
    };
  }, [snapshot, details, inError, config, hostDown, canRead, timeZone, kind, groupby, can]);
}
