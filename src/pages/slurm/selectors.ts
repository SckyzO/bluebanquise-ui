import type { Snapshot } from '../../data/model';
import { unchanged } from '../../data/unchanged';
import { partitionRows, type PartitionRow } from './partitions';
import { slurmGroups } from './stats';

export const selectSlurmGroups = unchanged(slurmGroups);
export const selectPartitionRows: (s: Snapshot) => PartitionRow[] = unchanged(partitionRows);
