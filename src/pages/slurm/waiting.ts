// The pending jobs counted: by why they wait, by partition and by user.
import type { SlurmJob } from '../../data/model';

// More names than that would be a list to read, and the table of the jobs is one.
const FIRST = 6;

/** Slurm's own word for a job that nothing holds back yet. */
const NONE = 'None';

/** The partitions a job asks for: slurmrestd writes those of a pending one in one text, "cpu,gpu". */
export const partitionsOf = (job: SlurmJob): string[] => [
  ...new Set(
    job.partition
      .split(',')
      .map((name) => name.trim())
      .filter((name) => name !== '')
  ),
];

function countBy(
  pending: readonly SlurmJob[],
  namesOf: (job: SlurmJob) => readonly string[]
): Map<string, number> {
  const counts = new Map<string, number>();
  for (const job of pending) {
    for (const name of namesOf(job)) counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return counts;
}

/** The pending jobs of each partition: a job submitted to two counts in both. */
export const waitingIn = (pending: readonly SlurmJob[]): ReadonlyMap<string, number> =>
  countBy(pending, partitionsOf);

export const reasonOfJob = (job: SlurmJob): string => job.reason || NONE;

const NAMES = {
  reason: (job: SlurmJob) => [reasonOfJob(job)],
  partition: partitionsOf,
  user: (job: SlurmJob) => [job.user],
};

/** The six names with the most jobs, then by name, and how many more there are. */
export function waitingBy(
  pending: readonly SlurmJob[],
  of: keyof typeof NAMES
): { first: { name: string; jobs: number }[]; more: number } {
  const all = [...countBy(pending, NAMES[of])]
    .map(([name, jobs]) => ({ name, jobs }))
    .sort((a, b) => b.jobs - a.jobs || (a.name < b.name ? -1 : 1));
  return { first: all.slice(0, FIRST), more: Math.max(0, all.length - FIRST) };
}
