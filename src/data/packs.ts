// Which packs a site has, and which of them have answered.
import { PACK_NAMES } from './actionNames';
import type { PackId, Snapshot, SourceTile } from './model';
import type { Unanswered } from './noData';

/**
 * False for a pack whose summary is a 404. True while it has not answered: its tile then has no age
 * either, but not that failure. A pack that has an age is there, whatever a list of it says.
 */
export const isInstalled = (tile: SourceTile): boolean =>
  tile.asOf !== 0 || tile.failure?.kind !== 'absent';

export const hasSupervision = (s: Snapshot) => isInstalled(s.sources.supervision);
export const hasOperation = (s: Snapshot) => isInstalled(s.sources.operation);
export const hasSlurm = (s: Snapshot) => isInstalled(s.sources.slurm);

const PACKS: readonly PackId[] = ['supervision', 'operation', 'slurm'];

/**
 * What a screen that gives the state of the hosts waits for: until a pack has answered, nothing
 * says how one is. It names the first installed pack; null once any has answered.
 */
export function waitingForPacks({
  sources,
  reads,
}: Pick<Snapshot, 'sources' | 'reads'>): Unanswered | null {
  if (PACKS.some((pack) => reads[`${pack}Summary`].asOf !== null)) return null;
  const pack = PACKS.find((p) => isInstalled(sources[p])) ?? 'supervision';
  return { read: reads[`${pack}Summary`], source: PACK_NAMES[pack] };
}

export const packAnswered = (s: Snapshot): boolean => waitingForPacks(s) === null;
