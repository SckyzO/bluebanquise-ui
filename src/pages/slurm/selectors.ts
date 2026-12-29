import { freshness } from '../../components/freshness';
import type { Snapshot } from '../../data/model';
import { noDataText, reasonOf, waitingForHosts } from '../../data/noData';
import { holds } from '../../data/normalize/parts';
import { isSlurmNotRead } from '../../data/normalize/summaries';
import { unchanged } from '../../data/unchanged';
import { partitionRows, type PartitionRow } from './partitions';
import { slurmGroups } from './stats';

/**
 * What the summary says when the pack cannot read Slurm, with the reason; null while it reads it.
 */
export const notReadText = ({ sources }: Pick<Snapshot, 'sources'>): string | null =>
  isSlurmNotRead(sources.slurm.text) ? sources.slurm.text : null;

export const STALE = 'Slurm data is stale';

/**
 * What the page can say of the nodes of Slurm. `waiting` is why it cannot give them yet, null once
 * it can.
 */
function nodesState({ reads, sources, now }: Snapshot) {
  const notRead = notReadText({ sources });
  // The summary gives the state of each node and the list the rest, for the hosts of the site's
  // list.
  const hosts = waitingForHosts(reads);
  const read = reasonOf(reads.slurmSummary, reads.slurmHosts);
  let waiting: string | null = null;
  if (hosts !== null) waiting = noDataText(hosts);
  else if (reads.slurmSummary.asOf === null || reads.slurmHosts.asOf === null) {
    // What the pack says of itself, unless a failure that counts says more.
    waiting = (holds(read.failure) ? null : notRead) ?? noDataText({ read, source: 'Slurm' });
  }
  return {
    waiting,
    stale: freshness(sources.slurm, sources.slurm.judgedAt ?? now) === 'stale',
    notRead,
    refresh: sources.slurm.refresh,
  };
}

export const selectNodesState = unchanged(nodesState);
export const selectSlurmGroups = unchanged(slurmGroups);
export const selectPartitionRows: (s: Snapshot) => PartitionRow[] = unchanged(partitionRows);
