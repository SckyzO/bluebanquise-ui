// What the Now tab reads, once per snapshot: the items, the returns of its window, their stages,
// and what the tab says around its table (the packs with no fresh data, the alerts about no host).
import { useMemo } from 'react';
import { useRole } from '../../app/role';
import { useTimeZone } from '../../app/time';
import { freshness } from '../../components/freshness';
import { useConfig } from '../../config';
import { startOfDay } from '../../data/day';
import type { Board, HostDetail, Snapshot } from '../../data/model';
import { inMaintenance } from '../../data/production';
import { useSnapshot, useSource } from '../../data/source';
import { backRowsOf, hostsInItems } from './backToday';
import { sinceOf } from './handover';
import { hostlessFiring, itemsOf } from './issues';
import { stagesOf, type Stages, type StagesInput } from './stages';
import type { Item } from './types';

const selectSnapshot = (s: Snapshot) => s;

/**
 * The details of the hosts whose Supervision says maintenance: who started it, why, since when,
 * and their steps back. Read once per snapshot, as `useHostDetail` does.
 */
export function useMaintenanceDetails(): ReadonlyMap<string, HostDetail> {
  const source = useSource();
  const snapshot = useSnapshot(selectSnapshot);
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

/** A pack whose data Now leaves out: since when it has none, null when it never answered. */
export interface StalePack {
  pack: 'supervision' | 'operation' | 'slurm';
  since: number | null;
}

/** What Now reads of one snapshot: the page reads it once, for the tab, its badge and the band. */
export interface NowData {
  items: Item[];
  stages: Stages;
  board: Board;
  /** The details of the nodes in maintenance: their steps back, which the issue panel reads too. */
  details: ReadonlyMap<string, HostDetail>;
  /** The firing alerts about no host: in no item. */
  hostless: number;
  stale: StalePack[];
}

const PACKS: readonly StalePack['pack'][] = ['supervision', 'operation', 'slurm'];

function staleOf({ sources, now }: Snapshot): StalePack[] {
  return PACKS.flatMap((pack) => {
    const fresh = freshness(sources[pack], now);
    if (fresh === 'ok') return [];
    return [{ pack, since: fresh === 'none' ? null : sources[pack].asOf }];
  });
}

/**
 * The Now tab's data. `kind` says where Back today starts: `today` at midnight in the Times zone,
 * `visit` (`?since=visit`) where the band starts, the last visit, else 24 hours back, so the two
 * count the same returns. `groupby` splits the rows by person or rack.
 */
export function useOperations(
  kind: StagesInput['window']['kind'],
  groupby: StagesInput['groupby']
): NowData {
  const snapshot = useSnapshot(selectSnapshot);
  const details = useMaintenanceDetails();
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
      hostless: hostlessFiring(snapshot),
      stale: staleOf(snapshot),
    };
  }, [snapshot, details, config, hostDown, canRead, timeZone, kind, groupby]);
}
