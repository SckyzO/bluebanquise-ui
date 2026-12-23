// The sources that have gone quiet, in the words of the banner over every page.
import { durationWords } from './age';
import type { ReadFailure, Snapshot, SourceId } from './model';
import { holds } from './normalize/parts';

const TILES: readonly [id: SourceId, name: string][] = [
  ['supervision', 'Supervision'],
  ['operation', 'Operation'],
  ['slurm', 'Slurm'],
  ['alertmanager', 'Alertmanager'],
  ['prometheus', 'Prometheus'],
  ['loki', 'Loki'],
];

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

/** The sources that have not answered twice in a row or more; null when there is none. */
export function outagesOf({ sources, reads }: Pick<Snapshot, 'sources' | 'reads'>): Outage | null {
  const all = [
    {
      name: "The cluster's host list",
      failure: reads.inventory.failure,
      answered: reads.inventory.asOf !== null,
    },
    ...TILES.map(([id, name]) => ({
      name,
      failure: sources[id].failure,
      answered:
        // Its tile has a time as soon as one of its two reads has answered.
        id === 'alertmanager'
          ? reads.alerts.asOf !== null && reads.silences.asOf !== null
          : sources[id].asOf !== 0,
    })),
  ];
  const quiet = all.flatMap(({ failure, ...source }) =>
    isQuiet(failure) ? [{ ...source, since: failure.since }] : []
  );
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
