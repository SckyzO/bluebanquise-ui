import { useRole } from '../../../app/role';
import { useHasTool } from '../../../app/site';
import { hasOperation, hasSlurm } from '../../../data/packs';
import { useSnapshot, useSource } from '../../../data/source';

/** What the need of a widget may ask of the site and of the reader. */
export interface WidgetSite {
  canRead: boolean;
  hasLoki: boolean;
  hasOperation: boolean;
  hasPlans: boolean;
  hasSlurm: boolean;
}

export function useWidgetSite(): WidgetSite {
  return {
    canRead: useRole().canRead,
    hasLoki: useHasTool('loki'),
    hasOperation: useSnapshot(hasOperation),
    hasPlans: useSource().can.plans,
    hasSlurm: useSnapshot(hasSlurm),
  };
}
