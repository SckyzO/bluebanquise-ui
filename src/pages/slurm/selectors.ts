import type { Snapshot } from '../../data/model';
import { partitionRows, type PartitionRow } from './partitions';
import { slurmGroups } from './stats';

// A tick builds a new snapshot, and these derive new arrays from it. A selector that returns an
// equal value as it was lets the page keep its render: useSnapshot compares with Object.is.
function unchanged<T>(select: (s: Snapshot) => T): (s: Snapshot) => T {
  let last: { json: string; value: T } | null = null;
  return (snapshot) => {
    const value = select(snapshot);
    const json = JSON.stringify(value);
    if (last === null || last.json !== json) last = { json, value };
    return last.value;
  };
}

export const selectSlurmGroups = unchanged(slurmGroups);
export const selectPartitionRows: (s: Snapshot) => PartitionRow[] = unchanged(partitionRows);
