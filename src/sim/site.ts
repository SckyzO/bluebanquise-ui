// What the size of a cluster is made of. A world has one site for its whole life.
import type { InventoryHost } from '../data/model';
import { baseline } from './baseline';
import { baselineLarge } from './baselineLarge';
import { baselineSmall } from './baselineSmall';
import { checksOf, GROUP_CHECKS, LARGE_CHECKS, type GroupChecks } from './checks';
import {
  GROUPS,
  INVENTORY,
  largeInventory,
  partitionsOf,
  smallInventory,
  type Inventory,
} from './inventory';
import type { World } from './world';

export type ClusterSize = 'small' | 'medium' | 'large';

/** What keeps the site's Slurm busy: slurm.ts says how each is used. */
export interface SlurmLoad {
  /** A running job ends with this probability at each tick. */
  end: number;
  /** The jobs users keep waiting in each partition. */
  backlog: { cpu: number; gpu: number };
  /** Once these all wait, a job more is submitted with this probability at each tick. */
  arrival: number;
  /** The jobs that wait at the start. */
  pending: number;
  /** The numbers of nodes that jobs ask for, one drawn for each job. */
  cpuNodes: readonly number[];
  gpuNodes: readonly number[];
  /** How many jobs are tried at most to fill the cluster at the start. */
  fillTries: number;
}

export interface Site extends Inventory {
  size: ClusterSize;
  byName: ReadonlyMap<string, InventoryHost>;
  /** Its `bluebanquise_supervision_checks`, in the order written. */
  checks: ReadonlyMap<string, GroupChecks>;
  load: SlurmLoad;
  /** Puts a new world in the state it starts from. */
  baseline(w: World, now: number): void;
}

const SITES: Record<ClusterSize, () => Omit<Site, 'size' | 'byName'>> = {
  small: () => {
    const site = smallInventory();
    return {
      ...site,
      checks: checksOf(site.inventory, GROUP_CHECKS),
      load: {
        end: 0.004,
        backlog: { cpu: 4, gpu: 1 },
        // Few jobs run, so few end: at the rate of the others the queue would grow without end.
        arrival: 0.01,
        pending: 5,
        cpuNodes: [1, 1, 2, 4],
        gpuNodes: [1, 1, 2],
        fillTries: 900,
      },
      baseline: baselineSmall,
    };
  },
  medium: () => ({
    groups: GROUPS,
    inventory: INVENTORY,
    partitionsOf,
    checks: GROUP_CHECKS,
    load: {
      end: 0.004,
      backlog: { cpu: 24, gpu: 6 },
      arrival: 0.1,
      pending: 46,
      cpuNodes: [1, 1, 1, 1, 2, 2, 2, 4, 4, 8, 16],
      gpuNodes: [1, 1, 1, 2, 2, 4],
      fillTries: 900,
    },
    baseline,
  }),
  large: () => {
    const site = largeInventory();
    return {
      ...site,
      checks: checksOf(site.inventory, LARGE_CHECKS),
      load: {
        end: 0.0004,
        backlog: { cpu: 1680, gpu: 720 },
        arrival: 0.1,
        pending: 2400,
        cpuNodes: [1, 1, 1, 1, 1, 1, 2, 2, 4, 8, 16, 32],
        gpuNodes: [1, 1, 1, 2, 2, 4],
        fillTries: 6000,
      },
      baseline: baselineLarge,
    };
  },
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
