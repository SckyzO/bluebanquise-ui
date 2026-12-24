// Which packs a site has, and which of them have answered.
import { PACK_NAMES } from './actionNames';
import type { PackId, Snapshot, SourceTile } from './model';
import { waitingForHosts, type Unanswered } from './noData';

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

/** The read of the summary of each pack, and what it asks. Empty for a pack that is not installed. */
export const SUMMARY_READS = PACKS.map(
  (pack) => ({ key: `${pack}Summary`, source: PACK_NAMES[pack] }) as const
);

/**
 * What a screen that gives the state of the hosts waits for: the host list, then the packs; null
 * once it can give it. Supervision, while it is installed, must have answered: without it no host
 * reads OK. Else one pack that answered is enough. `noPack` on a site with none, whatever the host
 * list does: no state will ever come.
 */
export function waitingForStates({
  sources,
  reads,
}: Pick<Snapshot, 'sources' | 'reads'>): Unanswered | 'noPack' | null {
  const pack = PACKS.find((p) => isInstalled(sources[p]));
  if (pack === undefined) return 'noPack';
  const hosts = waitingForHosts(reads);
  if (hosts !== null) return hosts;
  const unprobed = reads.supervisionSummary.asOf === null && isInstalled(sources.supervision);
  if (!unprobed && PACKS.some((p) => reads[`${p}Summary`].asOf !== null)) return null;
  return { read: reads[`${pack}Summary`], source: PACK_NAMES[pack] };
}

export const statesKnown = (s: Snapshot): boolean => waitingForStates(s) === null;
export const hasNoPack = (s: Snapshot): boolean => waitingForStates(s) === 'noPack';
