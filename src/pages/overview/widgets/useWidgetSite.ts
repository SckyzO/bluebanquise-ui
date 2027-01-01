import { useRole } from '../../../app/role';
import { useHasTool } from '../../../app/site';
import type { Snapshot } from '../../../data/model';
import { hasNoPack, hasOperation, hasSlurm } from '../../../data/packs';
import { useSnapshot, useSource } from '../../../data/source';

/** What the need of a widget may ask of the site and of the reader. */
export interface WidgetSite {
  canRead: boolean;
  hasLoki: boolean;
  hasOperation: boolean;
  hasPlans: boolean;
  hasSlurm: boolean;
  /** Racks, and a pack that says how their hosts are. So too until the host list has answered. */
  hasRacks: boolean;
}

const hasRacks = (s: Snapshot) =>
  !hasNoPack(s) && (s.reads.inventory.asOf === null || s.hosts.some((h) => h.rack !== null));

export function useWidgetSite(): WidgetSite {
  return {
    canRead: useRole().canRead,
    hasLoki: useHasTool('loki'),
    hasOperation: useSnapshot(hasOperation),
    hasPlans: useSource().can.plans,
    hasSlurm: useSnapshot(hasSlurm),
    hasRacks: useSnapshot(hasRacks),
  };
}
