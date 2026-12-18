// Take out of production on a set of nodes (spec §7): Drain, then Start maintenance on the nodes
// whose drain succeeded, as soon as the drain job ends. Pure: the Shell's `BatchRunner` reads it.
import type { ActionJob } from '../../data/model';

/**
 * The nodes a take-out starts maintenance on once its drain job ended: those whose result is ok, in
 * the job's order. null while the job runs. A node the job ended with no result for was not drained.
 */
export function takeOutNext(drain: ActionJob): string[] | null {
  if (drain.state === 'running') return null;
  return drain.hosts.filter((host) => drain.results[host]?.ok === true);
}
