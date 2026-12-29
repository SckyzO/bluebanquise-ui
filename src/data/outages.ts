// The sources that have gone quiet, in the words of the banner over every page.
import { durationWords } from './age';
import type { ReadFailure, ReadId, ReadState, Snapshot, SourceId } from './model';
import { SLURMRESTD, STORE_NAME } from './noData';
import { holds, isSilence } from './normalize/parts';
import { joinNames } from './joinNames';
import { SOURCE_NAMES } from './sourceNames';

export type Outage = {
  /** The host list first, then in the order of the Overview's line, slurmrestd, BBUI's store last. */
  names: string[];
  /**
   * Since when the one that has been quiet the longest gives nothing, in ms: its last answer, or
   * its first question that failed.
   */
  since: number;
  /** When it last answered, for one source alone; null when it never did, and for several. */
  lastAnswer: number | null;
  /** Whether each of them has answered before, so that the page shows its last data. */
  allAnswered: boolean;
  /** Whether one of them answers, with nothing that BBUI can read: a refused login has no data. */
  unreadable: boolean;
  /** The sentence of its failure, for one source alone that refuses a good login. */
  refusal: string | null;
};

/** A refusal or a wrong question is an answer: the tool is there. */
export const isQuiet = (failure: ReadFailure): boolean => holds(failure) && isSilence(failure.kind);

/** The failures of a source read by these, whether they all answered once, and the last answer. */
function ofReads(reads: ReadState[]) {
  const times = reads.flatMap((read) => read.asOf ?? []);
  return {
    failures: reads.map((read) => read.failure),
    answered: times.length === reads.length,
    lastAnswer: times.length === 0 ? null : Math.max(...times),
  };
}

/** The summary of each pack, and its lists. */
const PACK_READS: Partial<Record<SourceId, { summary: ReadId; lists: ReadId[] }>> = {
  supervision: { summary: 'supervisionSummary', lists: ['supervisionHosts'] },
  operation: { summary: 'operationSummary', lists: ['operationJobs'] },
  slurm: { summary: 'slurmSummary', lists: ['slurmHosts', 'slurmJobs'] },
};

/** The sources that give BBUI no good answer, by a failure that `holds`; null for none. */
export function outagesOf({ sources, reads }: Pick<Snapshot, 'sources' | 'reads'>): Outage | null {
  // The tile of a source with several reads holds one failure for them all, the oldest, which can
  // be a refusal that hides the silence of another: each is read on its own.
  const readsOf = (id: SourceId): ReadState[] => {
    if (id === 'alertmanager') return [reads.alerts, reads.silences];
    const pack = PACK_READS[id];
    if (pack !== undefined) {
      const lists = pack.lists.map((list) => reads[list]);
      // A list never asked, as for a viewer, says nothing.
      const asked = lists.filter((list) => list.asOf !== null || list.failure !== null);
      return [reads[pack.summary], ...asked];
    }
    const { asOf, failure } = sources[id];
    return [{ asOf: asOf === 0 ? null : asOf, failure }];
  };
  const all = [
    { name: "The cluster's host list", ...ofReads([reads.inventory]) },
    ...SOURCE_NAMES.map(({ id, name }) => ({ name, ...ofReads(readsOf(id)) })),
    // Not one of `SOURCE_NAMES`, which have a tile each. Never asked, as for a viewer, it says nothing.
    { name: SLURMRESTD, ...ofReads([reads.jobs]) },
    { name: STORE_NAME, ...ofReads([reads.board]) },
  ];
  const quiet = all.flatMap(({ name, answered, lastAnswer, failures }) => {
    const own = failures.flatMap((f) => (f !== null && isQuiet(f) ? [f] : []));
    if (own.length === 0) return [];
    return [{ name, answered, lastAnswer, since: Math.min(...own.map((f) => f.since)), own }];
  });
  if (quiet.length === 0) return null;
  const failed = quiet.flatMap((source) => source.own);
  const alone = quiet.length === 1 ? quiet[0] : null;
  const refusal = alone?.own.find((f) => f.refusedLogin);
  return {
    names: quiet.map((source) => source.name),
    since: Math.min(...quiet.map((source) => source.since)),
    lastAnswer: alone?.lastAnswer ?? null,
    allAnswered: quiet.every((source) => source.answered),
    unreadable: failed.some((f) => f.kind === 'unreadable' || f.refusedLogin),
    refusal: refusal?.message ?? null,
  };
}

/**
 * `what` stays the same while the outage lasts; `detail` has its age. With one unreadable source
 * among them, it says what is true of a silent one too.
 */
export function outageText(
  { names, since, lastAnswer, allAnswered, unreadable, refusal }: Outage,
  now: number
): { what: string; detail: string } {
  const one = names.length === 1;
  const ageOf = (from: number) => `for ${durationWords(from, now)}.`;
  const last = allAnswered ? ` Showing ${one ? 'its' : 'their'} last data.` : '';
  if (refusal !== null) {
    // Its question can be long after its last answer: the host list is read every ten minutes.
    const none =
      lastAnswer === null ? `No data ${ageOf(since)}` : `No new data ${ageOf(lastAnswer)}`;
    return { what: refusal, detail: `${none}${last}` };
  }
  return {
    what: `${joinNames(names)} ${one ? 'has' : 'have'} ${unreadable ? 'given no answer BBUI can read' : 'not answered'}`,
    detail: `${ageOf(since)}${last}`,
  };
}
