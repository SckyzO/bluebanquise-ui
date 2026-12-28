import { usePartState } from '../../app/site';
import { AUDIT_CUT_TEXT } from '../../data/logQuery';
import type { Snapshot } from '../../data/model';
import { noDataText } from '../../data/noData';
import { readRefreshError } from '../../data/refreshError';
import { useSnapshot } from '../../data/source';

const selectAudit = (s: Snapshot) => s.reads.audit;
const selectCut = (s: Snapshot) => s.auditCut === true;

/** How the read of the packs' audit goes: what was done on a host through them is in it. */
export function useAudit(): {
  /** Whether the site has it, in Loki. */
  hasAudit: boolean;
  /** Why an action may be missing: it has not answered, or it left the oldest out. Else null. */
  gap: string | null;
  /** Why what it gave is old; null while the banner says it. */
  error: string | null;
} {
  const hasAudit = usePartState('loki') === 'read';
  const read = useSnapshot(selectAudit);
  const cut = useSnapshot(selectCut) ? AUDIT_CUT_TEXT : null;
  const gap = read.asOf === null ? noDataText({ read, source: 'Loki' }) : cut;
  return {
    hasAudit,
    gap: hasAudit ? gap : null,
    error: readRefreshError(read, 'Loki'),
  };
}
