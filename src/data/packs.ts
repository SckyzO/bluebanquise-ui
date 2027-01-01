// Which packs a site has, and which of them have answered.
import { PACK_NAMES } from './actionNames';
import type { PackId, ReadFailure, Snapshot, SourceTile } from './model';
import { waitingForHosts, type Unanswered } from './noData';
import { holds } from './normalize/parts';
import { joinNames } from './joinNames';

/**
 * False for a pack whose summary is a 404. True while it has not answered: its tile then has no age
 * either, but not that failure. A pack that has an age is there, whatever a list of it says.
 */
export const isInstalled = (tile: SourceTile): boolean =>
  tile.asOf !== 0 || tile.failure?.kind !== 'absent';

export const hasSupervision = (s: Snapshot) => isInstalled(s.sources.supervision);
export const hasOperation = (s: Snapshot) => isInstalled(s.sources.operation);
export const hasSlurm = (s: Snapshot) => isInstalled(s.sources.slurm);

/**
 * Whether a host with no state of Slurm is known to be no node of it: false until the first summary
 * of an installed Slurm names one.
 */
export const isSlurmKnown = ({ sources, reads }: Pick<Snapshot, 'sources' | 'reads'>): boolean =>
  !isInstalled(sources.slurm) || reads.slurmSummary.asOf !== null;

export const PACKS: readonly PackId[] = ['supervision', 'operation', 'slurm'];

/** The read of the summary of each pack, and what it asks. Empty for a pack that is not installed. */
export const SUMMARY_READS = PACKS.map(
  (pack) => ({ key: `${pack}Summary`, source: PACK_NAMES[pack] }) as const
);

/**
 * Whether a summary has a failure that holds. Not one that was not asked, while a list of the pack
 * has it left alone: the pack may well answer it.
 */
export const isSilent = ({ failure }: { failure: ReadFailure | null }): boolean =>
  holds(failure) && !failure.unasked;

/**
 * Whether the federated state does without a pack, as the federator's map does, for a summary that
 * is silent. The data of one that was not asked turns gray with its age. Never Supervision: without
 * it no host reads OK, so its hosts turn gray in the same way.
 */
export const isLeftOut = (pack: PackId, summary: { failure: ReadFailure | null }): boolean =>
  pack !== 'supervision' && isSilent(summary);

/** The packs of the site that the federated state does without, by name. */
export const leftOutPacks = ({ sources, reads }: Snapshot): string[] =>
  PACKS.filter((p) => isInstalled(sources[p]) && isLeftOut(p, reads[`${p}Summary`])).map(
    (p) => PACK_NAMES[p]
  );

/**
 * The same, as a sentence ends with them; null for none. No reason is given while BBUI, which
 * failed, answers again and has not asked each of them: nobody knows yet.
 */
export function leftOutText(s: Snapshot): string | null {
  const names = leftOutPacks(s);
  if (names.length === 0) return null;
  const isUnsure = SUMMARY_READS.some(
    ({ key, source }) => names.includes(source) && s.reads[key].failure?.unsure
  );
  let why = isUnsure ? '' : ' (unavailable)';
  if (s.bbui !== null)
    why = s.bbui.onlyErrors ? ' (BBUI gives only errors)' : ' (BBUI does not answer)';
  return `${joinNames(names)}${why}.`;
}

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
