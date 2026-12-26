// What the Now tab reads, once per snapshot: the items, the returns of its window, their stages,
// and what the tab says around its table (the sources with no fresh data, what it still waits for,
// the alerts about no host).
import { useEffect, useMemo } from 'react';
import { useRole } from '../../app/role';
import { useTimeZone } from '../../app/time';
import { ALERTMANAGER } from '../../components/actions/actionText';
import { freshness } from '../../components/freshness';
import { useConfig } from '../../config';
import { PACK_NAMES } from '../../data/actionNames';
import { startOfDay } from '../../data/day';
import type { Board, HostDetail, PackId, Snapshot } from '../../data/model';
import { noDataText, waitingForHosts, type Unanswered } from '../../data/noData';
import { holds } from '../../data/normalize/parts';
import { isInstalled } from '../../data/packs';
import { inMaintenance, MAINTENANCE_MAX } from '../../data/production';
import { isStale } from '../../data/rules';
import { useSnapshot, useSource } from '../../data/source';
import { backRowsOf, hostsInItems } from './backToday';
import { sinceOf } from './handover';
import { hostlessFiring, itemsOf } from './issues';
import { stagesOf, type Stages, type StagesInput } from './stages';
import type { Item, Stage } from './types';

const selectSnapshot = (s: Snapshot) => s;

/**
 * Whether the hosts in maintenance are read, two requests each on a live site: not for who only
 * counts them, who then has the details that something else has read.
 */
interface Watching {
  watch: boolean;
}
const WATCH: Watching = { watch: true };

/**
 * The details of the hosts whose Supervision says maintenance: who started it, why, since when,
 * and their steps back. Read once per snapshot, as `useHostDetail` does.
 */
export function useMaintenanceDetails({ watch } = WATCH): ReadonlyMap<string, HostDetail> {
  const source = useSource();
  const snapshot = useSnapshot(selectSnapshot);
  // One string: a snapshot with the same hosts in maintenance asks for nothing again.
  const names = useMemo(
    () =>
      snapshot.hosts
        .filter(inMaintenance)
        .map((h) => h.name)
        .join(' '),
    [snapshot.hosts]
  );
  useEffect(() => {
    if (watch && names !== '') return source.watchHosts(names.split(' '), 'maintenance');
  }, [source, names, watch]);
  return useMemo(() => {
    const details = new Map<string, HostDetail>();
    for (const host of snapshot.hosts) {
      if (!inMaintenance(host)) continue;
      const detail = source.hostDetail(host.name);
      if (detail?.status === 'ready') details.set(host.name, detail);
    }
    return details;
  }, [source, snapshot]);
}

/** A source whose data Now leaves out: since when it has none, null when it never gave any. */
export interface StalePack {
  pack: PackId | 'alertmanager';
  since: number | null;
  /** What it answers in the place of data, when it does answer. */
  why?: string;
}

/** What Now reads of one snapshot: the page reads it once, for the tab, its badge and the band. */
export interface NowData {
  items: Item[];
  stages: Stages;
  board: Board;
  /** The details of the nodes in maintenance: their steps back, which the issue panel reads too. */
  details: ReadonlyMap<string, HostDetail>;
  /** The firing alerts about no host: in no item. 0 until the hosts are known. */
  hostless: number;
  stale: StalePack[];
  /** By stage, what must still answer before a count of none can be said. */
  waiting: Waiting;
  /** How many hosts are in maintenance, when that is more than are read; null otherwise. */
  tooMany: number | null;
}

export type Waiting = Partial<Record<Stage, Unanswered | null>>;

const PACKS: readonly PackId[] = ['supervision', 'operation', 'slurm'];

/** What a source that has never given data answers, while it does answer. */
function neverGave(pack: StalePack['pack'], { read, source }: Unanswered): StalePack {
  const { failure } = read;
  const answers = failure !== null && failure.kind !== 'down' && holds(failure);
  return { pack, since: null, ...(answers && { why: noDataText({ read, source }) }) };
}

function staleOf({ sources, reads, now }: Snapshot): StalePack[] {
  const packs = PACKS.flatMap((pack): StalePack[] => {
    if (!isInstalled(sources[pack])) return [];
    const read = reads[`${pack}Summary`];
    const fresh = freshness(sources[pack], now);
    // A Slurm that names no node yet has an age, and has given nothing.
    if (fresh === 'none' || read.asOf === null) {
      return [neverGave(pack, { read, source: PACK_NAMES[pack] })];
    }
    return fresh === 'ok' ? [] : [{ pack, since: sources[pack].asOf }];
  });
  // Not the age of its tile, which waits for its silences too.
  const { asOf } = reads.alerts;
  const { refresh } = sources.alertmanager;
  if (asOf === null) {
    packs.push(neverGave('alertmanager', { read: reads.alerts, source: ALERTMANAGER }));
  } else if (refresh !== null && isStale(asOf, refresh, now)) {
    packs.push({ pack: 'alertmanager', since: asOf });
  }
  return packs;
}

function waitingOf({ sources, reads }: Snapshot): Waiting {
  const hosts = waitingForHosts(reads);
  const pack = (id: PackId): Unanswered | null => {
    const read = reads[`${id}Summary`];
    return isInstalled(sources[id]) && read.asOf === null ? { read, source: PACK_NAMES[id] } : null;
  };
  const alerts = reads.alerts.asOf === null ? { read: reads.alerts, source: ALERTMANAGER } : null;
  return {
    detected: hosts ?? alerts ?? pack('supervision') ?? pack('slurm'),
    maintenance: hosts ?? pack('supervision'),
  };
}

/** The hosts in maintenance, when there are more than a live site reads. */
function tooManyOf(snapshot: Snapshot, details: ReadonlyMap<string, HostDetail>): number | null {
  const names = snapshot.hosts.filter(inMaintenance).map((h) => h.name);
  const past = names.sort().slice(MAINTENANCE_MAX);
  return past.some((name) => details.get(name)?.supervision === null) ? names.length : null;
}

/**
 * The Now tab's data. `kind` says where Back today starts: `today` at midnight in the Times zone,
 * `visit` (`?since=visit`) where the band starts, the last visit, else 24 hours back, so the two
 * count the same returns. `groupby` splits the rows by person or rack. `watch`: see
 * `useMaintenanceDetails`.
 */
export function useOperations(
  kind: StagesInput['window']['kind'],
  groupby: StagesInput['groupby'],
  watching = WATCH
): NowData {
  const snapshot = useSnapshot(selectSnapshot);
  const details = useMaintenanceDetails(watching);
  const {
    operations: config,
    alerts: { hostDown },
  } = useConfig();
  // Operators and admins read the free text; a viewer, states and names.
  const { canRead } = useRole();
  const timeZone = useTimeZone();
  return useMemo(() => {
    const { board, now } = snapshot;
    const items = itemsOf(snapshot, board, details, config, hostDown);
    const from = kind === 'visit' ? sinceOf(board, now) : startOfDay(now, timeZone);
    const back = backRowsOf(board, snapshot, hostsInItems(items), from);
    const stages = stagesOf({
      items,
      back,
      board,
      snapshot,
      details,
      config,
      window: { kind, from },
      canRead,
      groupby,
    });
    return {
      items,
      stages,
      board,
      details,
      hostless: snapshot.reads.inventory.asOf === null ? 0 : hostlessFiring(snapshot),
      stale: staleOf(snapshot),
      waiting: waitingOf(snapshot),
      // A viewer sees who and why of none.
      tooMany: canRead ? tooManyOf(snapshot, details) : null,
    };
  }, [snapshot, details, config, hostDown, canRead, timeZone, kind, groupby]);
}
