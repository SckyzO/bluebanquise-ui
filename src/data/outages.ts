// The sources that have gone quiet, in the words of the banner over every page.
import { durationWords } from './age';
import type { ReadFailure, ReadState, Snapshot } from './model';
import { holds } from './normalize/parts';
import { SOURCE_NAMES } from './sourceNames';

export type Outage = {
  /** The host list first, then in the order of the source tiles. */
  names: string[];
  /** The first failure of the source that has been quiet the longest, in ms. */
  since: number;
  /** Whether each of them has answered before, so that the page shows its last data. */
  allAnswered: boolean;
};

/** A refusal or a wrong question is an answer: the tool is there. */
const isQuiet = (failure: ReadFailure | null): failure is ReadFailure =>
  holds(failure) && (failure.kind === 'down' || failure.kind === 'unreadable');

/** The failures of a source read by these, and whether they all answered once. */
const ofReads = (...reads: ReadState[]) => ({
  failures: reads.map((read) => read.failure),
  answered: reads.every((read) => read.asOf !== null),
});

/** The sources that have not answered twice in a row or more; null when there is none. */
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
    const since = failures.filter(isQuiet).map((failure) => failure.since);
    return since.length === 0 ? [] : [{ name, answered, since: Math.min(...since) }];
  });
  if (quiet.length === 0) return null;
  return {
    names: quiet.map((source) => source.name),
    since: Math.min(...quiet.map((source) => source.since)),
    allAnswered: quiet.every((source) => source.answered),
  };
}

/** "Prometheus", "Supervision and Loki", "Supervision, Slurm and Loki". */
const listed = (names: string[]) =>
  names.length === 1 ? names[0]! : `${names.slice(0, -1).join(', ')} and ${names.at(-1)!}`;

/** `what` stays the same while the outage lasts; `detail` has its age. */
export function outageText(
  { names, since, allAnswered }: Outage,
  now: number
): { what: string; detail: string } {
  const one = names.length === 1;
  const age = `for ${durationWords(since, now)}.`;
  return {
    what: `${listed(names)} ${one ? 'has' : 'have'} not answered`,
    detail: allAnswered ? `${age} Showing ${one ? 'its' : 'their'} last data.` : age,
  };
}
