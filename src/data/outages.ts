// The sources that have gone quiet, in the words of the banner over every page.
import { durationWords } from './age';
import type { ReadFailure, ReadState, Snapshot } from './model';
import { holds } from './normalize/parts';
import { joinNames } from './production';
import { SOURCE_NAMES } from './sourceNames';

export type Outage = {
  /** The host list first, then in the order of the source tiles. */
  names: string[];
  /** The first failure of the source that has been quiet the longest, in ms. */
  since: number;
  /** Whether each of them has answered before, so that the page shows its last data. */
  allAnswered: boolean;
  /** Whether one of them answers, with something that BBUI cannot read. */
  unreadable: boolean;
};

/** A refusal or a wrong question is an answer: the tool is there. */
export const isQuiet = (failure: ReadFailure): boolean =>
  holds(failure) && (failure.kind === 'down' || failure.kind === 'unreadable');

/** The failures of a source read by these, and whether they all answered once. */
const ofReads = (...reads: ReadState[]) => ({
  failures: reads.map((read) => read.failure),
  answered: reads.every((read) => read.asOf !== null),
});

/** The sources that BBUI has had no good answer from twice in a row or more; null for none. */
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
    const unreadable = own.some((f) => f.kind === 'unreadable');
    return [{ name, answered, since: Math.min(...own.map((f) => f.since)), unreadable }];
  });
  if (quiet.length === 0) return null;
  return {
    names: quiet.map((source) => source.name),
    since: Math.min(...quiet.map((source) => source.since)),
    allAnswered: quiet.every((source) => source.answered),
    unreadable: quiet.some((source) => source.unreadable),
  };
}

/**
 * `what` stays the same while the outage lasts; `detail` has its age. With one unreadable source
 * among them, it says what is true of a silent one too.
 */
export function outageText(
  { names, since, allAnswered, unreadable }: Outage,
  now: number
): { what: string; detail: string } {
  const one = names.length === 1;
  const age = `for ${durationWords(since, now)}.`;
  return {
    what: `${joinNames(names)} ${one ? 'has' : 'have'} ${unreadable ? 'given no answer BBUI can read' : 'not answered'}`,
    detail: allAnswered ? `${age} Showing ${one ? 'its' : 'their'} last data.` : age,
  };
}
