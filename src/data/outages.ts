// The sources that have gone quiet, in the words of the banner over every page.
import { durationWords } from './age';
import type { ReadFailure, ReadState, Snapshot } from './model';
import { holds, isSilence } from './normalize/parts';
import { joinNames } from './production';
import { SOURCE_NAMES } from './sourceNames';

export type Outage = {
  /** The host list first, then in the order of the source tiles. */
  names: string[];
  /**
   * Since when the one that has been quiet the longest gives nothing, in ms: its last answer, or its
   * first question that failed.
   */
  since: number;
  /** Whether each of them has answered before, so that the page shows its last data. */
  allAnswered: boolean;
  /** Whether one of them answers, with nothing that BBUI can read: a refused login has no data. */
  unreadable: boolean;
  /** The sentence of its failure, for one source alone that refuses a good login. */
  refusal: string | null;
};

/** A refusal or a wrong question is an answer: the tool is there. */
export const isQuiet = (failure: ReadFailure): boolean =>
  holds(failure) && isSilence(failure.kind);

/** A 401 to a good login is `down`, as no answer is: its sentence alone tells (live/http.ts). */
const refusesLogin = (failure: ReadFailure): boolean =>
  failure.message.endsWith(' refused a login that BBUI accepts.');

/** The failures of a source read by these, and whether they all answered once. */
const ofReads = (...reads: ReadState[]) => ({
  failures: reads.map((read) => read.failure),
  answered: reads.every((read) => read.asOf !== null),
});

/** The sources that give BBUI no good answer, by a failure that `holds`; null for none. */
export function outagesOf({ sources, reads }: Pick<Snapshot, 'sources' | 'reads'>): Outage | null {
  const all = [
    { name: "The cluster's host list", ...ofReads(reads.inventory) },
    ...SOURCE_NAMES.map(({ id, name }) => ({
      name,
      // Its tile holds one failure for its two reads, and has a time as soon as one has answered.
      ...(id === 'alertmanager'
        ? ofReads(reads.alerts, reads.silences)
        : { failures: [sources[id].failure], answered: sources[id].asOf !== 0 }),
    })),
  ];
  const quiet = all.flatMap(({ name, answered, failures }) => {
    const own = failures.flatMap((f) => (f !== null && isQuiet(f) ? [f] : []));
    if (own.length === 0) return [];
    return [{ name, answered, since: Math.min(...own.map((f) => f.since)), own }];
  });
  if (quiet.length === 0) return null;
  const failed = quiet.flatMap((source) => source.own);
  const refusal = quiet.length === 1 ? failed.find(refusesLogin) : undefined;
  return {
    names: quiet.map((source) => source.name),
    since: Math.min(...quiet.map((source) => source.since)),
    allAnswered: quiet.every((source) => source.answered),
    unreadable: failed.some((f) => f.kind === 'unreadable' || refusesLogin(f)),
    refusal: refusal?.message ?? null,
  };
}

/**
 * `what` stays the same while the outage lasts; `detail` has its age. With one unreadable source
 * among them, it says what is true of a silent one too.
 */
export function outageText(
  { names, since, allAnswered, unreadable, refusal }: Outage,
  now: number
): { what: string; detail: string } {
  const one = names.length === 1;
  const age = `for ${durationWords(since, now)}.`;
  const last = allAnswered ? ` Showing ${one ? 'its' : 'their'} last data.` : '';
  if (refusal !== null) {
    return { what: refusal, detail: `No ${allAnswered ? 'new ' : ''}data ${age}${last}` };
  }
  return {
    what: `${joinNames(names)} ${one ? 'has' : 'have'} ${unreadable ? 'given no answer BBUI can read' : 'not answered'}`,
    detail: `${age}${last}`,
  };
}
