// The queue of Slurm counted, in one walk of its jobs: 2,400 of them wait on a large cluster.
import type { SlurmJob } from '../../../data/model';
import { partitionsOf, reasonOfJob } from '../../slurm/waiting';

/** The jobs that wait for one reason. `oldest`: the first one submitted, null when Slurm does not say. */
export interface Waiting {
  name: string;
  jobs: number;
  oldest: number | null;
}
export interface QueuePartition {
  name: string;
  running: number;
  waiting: number;
  oldest: number | null;
  reasons: Waiting[];
}
interface Queue {
  waiting: number;
  oldest: number | null;
  /** The most jobs first. */
  reasons: Waiting[];
  /**
   * Those with the most waiting first. A job submitted to two is in both, and one whose partition
   * Slurm does not give is in "".
   */
  partitions: QueuePartition[];
}

const older = (a: number | null, b: number | null) =>
  a === null ? b : b === null ? a : Math.min(a, b);
const byName = (a: { name: string }, b: { name: string }) => (a.name < b.name ? -1 : 1);
const mostFirst = (a: Waiting, b: Waiting) => b.jobs - a.jobs || byName(a, b);

function rowsOf(job: SlurmJob): string[] {
  const names = partitionsOf(job);
  return names.length === 0 ? [''] : names;
}

function add(to: Map<string, Waiting>, name: string, submit: number | null) {
  const { jobs, oldest } = to.get(name) ?? { jobs: 0, oldest: null };
  to.set(name, { name, jobs: jobs + 1, oldest: older(oldest, submit) });
}
const oldestOf = (groups: Iterable<Waiting>): number | null =>
  [...groups].reduce<number | null>((oldest, group) => older(oldest, group.oldest), null);

export function queueOf({
  running,
  pending,
}: {
  running: readonly SlurmJob[];
  pending: readonly SlurmJob[];
}): Queue {
  const all = new Map<string, Waiting>();
  const byPartition = new Map<
    string,
    { running: number; waiting: number; reasons: Map<string, Waiting> }
  >();
  const partition = (name: string) => {
    const known = byPartition.get(name);
    if (known !== undefined) return known;
    const made = { running: 0, waiting: 0, reasons: new Map<string, Waiting>() };
    byPartition.set(name, made);
    return made;
  };
  for (const job of running) {
    for (const name of rowsOf(job)) partition(name).running += 1;
  }
  for (const job of pending) {
    const reason = reasonOfJob(job);
    add(all, reason, job.submit);
    for (const name of rowsOf(job)) {
      const at = partition(name);
      at.waiting += 1;
      add(at.reasons, reason, job.submit);
    }
  }
  const reasons = [...all.values()].sort(mostFirst);
  return {
    waiting: pending.length,
    oldest: oldestOf(reasons),
    reasons,
    partitions: [...byPartition]
      .map(([name, { reasons: here, ...counts }]) => ({
        name,
        ...counts,
        oldest: oldestOf(here.values()),
        reasons: [...here.values()].sort(mostFirst),
      }))
      .sort((a, b) => b.waiting - a.waiting || byName(a, b)),
  };
}
