import type { ClusterEvent } from './model';

/** A kind in words: "Maintenance Start", and "Audit line" for the audit trail. */
export function kindLabel(kind: ClusterEvent['kind']): string {
  return kind === 'AUDIT' ? 'Audit line' : kind.replace(/([a-z])([A-Z])/g, '$1 $2');
}
