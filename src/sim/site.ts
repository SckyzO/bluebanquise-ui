// What the size of a cluster is made of. A world has one site for its whole life.
import type { InventoryHost } from '../data/model';
import { baseline } from './baseline';
import { GROUP_CHECKS, type GroupChecks } from './checks';
import { GROUPS, INVENTORY, partitionsOf, type Group } from './inventory';
import type { World } from './world';

export type ClusterSize = 'medium';

/** What keeps the site's Slurm busy: slurm.ts says how each is used. */
export interface SlurmLoad {
  /** A running job ends with this probability at each tick. */
  end: number;
  /** The jobs users keep waiting in each partition. */
  backlog: { cpu: number; gpu: number };
  /** The jobs that wait at the start. */
  pending: number;
  /** The numbers of nodes that jobs ask for, one drawn for each job. */
  cpuNodes: readonly number[];
  gpuNodes: readonly number[];
  /** How many jobs are tried at most to fill the cluster at the start. */
  fillTries: number;
}

export interface Site {
  size: ClusterSize;
  groups: readonly Group[];
  /** Every host, group by group. */
  inventory: readonly InventoryHost[];
  byName: ReadonlyMap<string, InventoryHost>;
  /** The Slurm partitions of a host of `group`, none for one that is not a Slurm node. */
  partitionsOf(name: string, group: Group): string[];
  /** Its `bluebanquise_supervision_checks`, in the order written. */
  checks: ReadonlyMap<string, GroupChecks>;
  load: SlurmLoad;
  /** Puts a new world in the state it starts from. */
  baseline(w: World, now: number): void;
}

const SITES: Record<ClusterSize, () => Omit<Site, 'size' | 'byName'>> = {
  medium: () => ({
    groups: GROUPS,
    inventory: INVENTORY,
    partitionsOf,
    checks: GROUP_CHECKS,
    load: {
      end: 0.004,
      backlog: { cpu: 24, gpu: 6 },
      pending: 46,
      cpuNodes: [1, 1, 1, 1, 2, 2, 2, 4, 4, 8, 16],
      gpuNodes: [1, 1, 1, 2, 2, 4],
      fillTries: 900,
    },
    baseline,
  }),
};

const made = new Map<ClusterSize, Site>();

/** The site of that size, made when it is first asked for. */
export function siteOf(size: ClusterSize): Site {
  let site = made.get(size);
  if (site === undefined) {
    const parts = SITES[size]();
    site = { size, ...parts, byName: new Map(parts.inventory.map((h) => [h.name, h])) };
    made.set(size, site);
  }
  return site;
}
