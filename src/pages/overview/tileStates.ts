// The color of the four tiles of the Overview that have a state, and when their number is sure.
import { freshness } from '../../components/freshness';
import type { Alert, PackId, ReadId, Snapshot } from '../../data/model';
import { holds } from '../../data/normalize/parts';
import { isInstalled } from '../../data/packs';
import { notReadText } from '../slurm/selectors';
import type { ComputeCounts, InfrastructureCounts } from './tileCounts';

/** Red, orange or green, as the intents of Cosmos. A tile with no state has none: null. */
export type TileState = 'danger' | 'warning' | 'success';

/** The reads of each pack that a number of a tile may come from. */
const PACK_OF: Partial<Record<ReadId, PackId>> = {
  supervisionSummary: 'supervision',
  supervisionHosts: 'supervision',
  operationSummary: 'operation',
  slurmSummary: 'slurm',
  slurmHosts: 'slurm',
};

/** Whether none of these has a failure that holds. A pack that the site does not have never fails. */
const allAnswer = ({ reads, sources }: Snapshot, ...ids: ReadId[]): boolean =>
  ids.every((id) => {
    const pack = PACK_OF[id];
    return !holds(reads[id].failure) || (pack !== undefined && !isInstalled(sources[pack]));
  });

/**
 * Whether no alert can be missing from those of Alertmanager. Without Prometheus none is renewed and
 * no new one comes, and one that never reached Alertmanager is not among them.
 */
export const hasEveryAlert = (s: Snapshot): boolean =>
  allAnswer(s, 'pending') && s.unreached.length === 0;

export const areIssuesSure = (s: Snapshot): boolean =>
  notReadText(s) === null &&
  hasEveryAlert(s) &&
  allAnswer(
    s,
    'inventory',
    'alerts',
    'supervisionSummary',
    'supervisionHosts',
    'slurmSummary',
    'slurmHosts',
    'board'
  );

const isOld = ({ sources, now }: Snapshot, pack: PackId): boolean =>
  freshness(sources[pack], sources[pack].judgedAt ?? now) === 'stale';

export const areAlertsSure = (s: Snapshot): boolean => allAnswer(s, 'alerts');

/** The tile waits for the other packs to have answered once, and not for Operation. */
export const isInfrastructureSure = (s: Snapshot): boolean =>
  (s.reads.operationSummary.asOf !== null || !isInstalled(s.sources.operation)) &&
  allAnswer(s, 'inventory', 'supervisionSummary', 'operationSummary', 'slurmSummary');

/** Only Supervision says whether a node that Slurm no longer hears is in maintenance, or down. */
export const isComputeSure = (s: Snapshot): boolean =>
  notReadText(s) === null &&
  allAnswer(s, 'inventory', 'slurmSummary') &&
  ((allAnswer(s, 'supervisionSummary') && !isOld(s, 'supervision')) ||
    !s.hosts.some((h) => h.notResponding));

/**
 * `count`: the issues that nobody is on, null while it is not known. With a source missing it is a
 * minimum: one or more still calls for someone, and none is not known to be none.
 */
export function issuesState(count: number | null, isSure: boolean): TileState | null {
  if (count === null) return null;
  if (count > 0) return 'warning';
  return isSure ? 'success' : null;
}

/**
 * Of the alerts that fire (`firingAlerts`). Info alone asks for nothing. Without `hasEvery`, a worse
 * one may be missing: what is there keeps its color, and nothing is green.
 */
export function alertsState(
  firing: readonly Alert[],
  isSure: boolean,
  hasEvery: boolean
): TileState | null {
  if (!isSure) return null;
  if (firing.some((a) => a.severity === 'critical')) return 'danger';
  if (firing.some((a) => a.severity === 'warning')) return 'warning';
  return hasEvery ? 'success' : null;
}

export function infrastructureState(
  { total, red, error, unknown }: Pick<InfrastructureCounts, 'total' | 'red' | 'error' | 'unknown'>,
  isSure: boolean
): TileState | null {
  if (!isSure || total === 0) return null;
  if (red) return 'danger';
  return error + unknown > 0 ? 'warning' : 'success';
}

/** A drained node is not enough: a cluster has some all year. */
export function computeState(
  { total, red, down }: Pick<ComputeCounts, 'total' | 'red' | 'down'>,
  isSure: boolean
): TileState | null {
  if (!isSure || total === 0) return null;
  if (red) return 'danger';
  return down > 0 ? 'warning' : 'success';
}
