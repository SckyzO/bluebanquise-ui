// What gives BBUI no good answer: the services of the site, and three reads that are no service.
import type { ReadFailure, ReadId, ReadState, Snapshot, SourceId } from './model';
import { refusalText, SLURMRESTD, STORE_NAME } from './noData';
import { holds, isSilence } from './normalize/parts';
import { isSlurmNotRead } from './normalize/summaries';
import { isInstalled } from './packs';
import { SOURCE_NAMES } from './sourceNames';

export type OutageId = SourceId | 'inventory' | 'jobs' | 'board';

export type Outage = {
  id: OutageId;
  name: string;
  /**
   * Since when it gives nothing, in ms: its last answer, or its first question that failed. null for
   * a Slurm pack that has never read Slurm.
   */
  since: number | null;
  /** The time of the last data that the failing reads gave, null when they never gave any. */
  lastAnswer: number | null;
  /** Whether its main read has come once, so that the page shows its last data. */
  answered: boolean;
  /** What its failure says. */
  why: string;
  /** Whether it does answer, and refuses or has nothing: `why` says it better than a silence. */
  answers: boolean;
  /** Whether it gives an answer that BBUI cannot read. */
  unreadable: boolean;
};

/** What the pages miss, or what may be out of date, while one of them does not answer. */
export const LOST: Record<OutageId, string> = {
  supervision: 'The checks and the maintenances may have changed since.',
  operation: 'The power states and the BMCs may have changed since.',
  slurm: 'The node states and the jobs may have changed since.',
  alertmanager: 'The alerts and the silences may have changed since.',
  prometheus: 'No charts, no CPU and GPU numbers, and no new alert can fire.',
  loki: 'No logs, and What happened misses the events of the packs.',
  inventory: 'New hosts do not show.',
  jobs: 'The lists of jobs may have changed since.',
  board: 'Who is on what may have changed since, and nothing can be saved.',
};

/** These two sentences are true of a source that never answered too. The others tell of its data. */
const LOST_ANYWAY: ReadonlySet<OutageId> = new Set(['prometheus', 'loki']);

export const lostOf = (id: OutageId, answered: boolean): string =>
  answered || LOST_ANYWAY.has(id) ? LOST[id] : 'No data from it yet.';

/**
 * Whether a failure counts: not while BBUI, which failed, answers again and has not asked the tool
 * since.
 */
const counts = (failure: ReadFailure | null): failure is ReadFailure =>
  holds(failure) && !failure.unsure;

/** A refusal or a wrong question is an answer: the tool is there. */
export const isQuiet = (failure: ReadFailure): boolean =>
  counts(failure) && isSilence(failure.kind);

/** What is read of each service: the read that its text comes from, then the others. */
export const SERVICE_READS: Record<SourceId, readonly [ReadId, ...ReadId[]]> = {
  supervision: ['supervisionSummary', 'supervisionHosts'],
  operation: ['operationSummary', 'operationJobs'],
  slurm: ['slurmSummary', 'slurmHosts', 'slurmJobs'],
  alertmanager: ['alerts', 'silences'],
  prometheus: ['pending'],
  loki: ['audit'],
};

const PACKS: ReadonlySet<SourceId> = new Set(['supervision', 'operation', 'slurm']);
export const isPack = (id: SourceId): boolean => PACKS.has(id);

/** The outage that these failures make; null for none. */
function outageOf(
  { id, name }: Pick<Outage, 'id' | 'name'>,
  reads: readonly ReadState[],
  failures: readonly ReadFailure[]
): Outage | null {
  if (failures.length === 0) return null;
  // One read that is refused does not hide the silence of another.
  const quiet = failures.filter(isQuiet);
  const own = quiet.length > 0 ? quiet : failures;
  // An error of BBUI is one of them: it did answer. The silence of the tool itself counts more.
  const refusal =
    own.find((f) => f.refusedLogin || !isSilence(f.kind)) ??
    (own.every((f) => f.bbuiError) ? own[0] : undefined);
  const told = refusal ?? own.find((f) => !f.bbuiError)!;
  const times = reads.flatMap(({ asOf, failure }) =>
    asOf !== null && failure !== null && own.includes(failure) ? [asOf] : []
  );
  return {
    id,
    name,
    // Its own silence when it is known apart from that of BBUI.
    since: Math.min(...own.map((f) => f.toolSince ?? f.since)),
    lastAnswer: times.length === 0 ? null : Math.min(...times),
    answered: reads[0]!.asOf !== null,
    why: refusalText(told, name) ?? told.message,
    answers: refusal !== undefined,
    unreadable: own.some((f) => f.kind === 'unreadable'),
  };
}

/** The Slurm pack that answers, and cannot read Slurm: its text says why. */
function notReadOutage(s: Pick<Snapshot, 'sources' | 'reads'>): Outage | null {
  const { slurm } = s.sources;
  if (!isSlurmNotRead(slurm.text) || s.reads.slurmSummary.failure?.unsure) return null;
  // One that has never read it dates its empty summary from the question: that is no data.
  const answered = s.reads.slurmSummary.asOf !== null;
  return {
    id: 'slurm',
    name: 'Slurm',
    since: answered ? slurm.asOf : null,
    lastAnswer: answered ? slurm.asOf : null,
    answered,
    why: slurm.text,
    answers: true,
    unreadable: false,
  };
}

/**
 * All that gives no good answer, by a failure that `holds`: the host list first, then the services
 * in the order of their names, slurmrestd, and BBUI's store last. A service that refuses is one of
 * them, at once. The three others are there only when they are silent: the pages that need them say
 * that they refuse.
 */
export function outagesOf(s: Pick<Snapshot, 'sources' | 'reads'>): Outage[] {
  const { sources, reads } = s;
  // The tile of a service holds one failure for all its reads, the oldest: each is read on its own.
  const service = ({ id, name }: { id: SourceId; name: string }) => {
    if (isPack(id) && !isInstalled(sources[id])) return null;
    const own = SERVICE_READS[id].map((read) => reads[read]);
    const failures = own.map((read) => read.failure).filter(counts);
    return outageOf({ id, name }, own, failures) ?? (id === 'slurm' ? notReadOutage(s) : null);
  };
  const other = (id: 'inventory' | 'jobs' | 'board', name: string) => {
    const { failure } = reads[id];
    return outageOf(
      { id, name },
      [reads[id]],
      failure !== null && isQuiet(failure) ? [failure] : []
    );
  };
  return [
    other('inventory', "The cluster's host list"),
    ...SOURCE_NAMES.map(service),
    other('jobs', SLURMRESTD),
    other('board', STORE_NAME),
  ].filter((outage) => outage !== null);
}
