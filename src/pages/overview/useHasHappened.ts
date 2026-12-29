import { useRole } from '../../app/role';
import { useHasTool } from '../../app/site';
import { hasOperation, hasSlurm } from '../../data/packs';
import { useSnapshot } from '../../data/source';

/**
 * Whether the page has "What happened": its texts are not for a viewer, and a site with neither Loki
 * nor a pack that lists its jobs has nothing to put in it.
 */
export function useHasHappened(): boolean {
  const { canRead } = useRole();
  const loki = useHasTool('loki');
  const operation = useSnapshot(hasOperation);
  const slurm = useSnapshot(hasSlurm);
  return canRead && (loki || operation || slurm);
}
