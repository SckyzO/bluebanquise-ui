import { freshness } from '../../components/freshness';
import type { Snapshot } from '../../data/model';
import { waitingForHosts, type Unanswered } from '../../data/noData';
import { unchanged } from '../../data/unchanged';
import { partitionRows, type PartitionRow } from './partitions';
import { slurmGroups } from './stats';

// What the summary says when the pack's worker cannot read Slurm: a 200 whose data only ages.
const NOT_READ = 'Slurm not read: ';

/** What the page can say of the nodes of Slurm. */
function nodesState({ reads, sources, now }: Snapshot) {
  // The summary gives the state of each node and the list the rest, for the hosts of the site's
  // list. The list is not asked before the summary has answered: until then, the summary says why.
  const list = reads.slurmSummary.asOf === null ? reads.slurmSummary : reads.slurmHosts;
  const waiting: Unanswered | null =
    waitingForHosts(reads) ?? (list.asOf === null ? { read: list, source: 'Slurm' } : null);
  return {
    waiting,
    stale: freshness(sources.slurm, now) === 'stale',
    notRead: sources.slurm.text.startsWith(NOT_READ) ? sources.slurm.text : null,
    refresh: sources.slurm.refresh,
  };
}

export const selectNodesState = unchanged(nodesState);
export const selectSlurmGroups = unchanged(slurmGroups);
export const selectPartitionRows: (s: Snapshot) => PartitionRow[] = unchanged(partitionRows);
