import { usePartState } from '../../app/site';
import type { Snapshot } from '../../data/model';
import { noDataText } from '../../data/noData';
import { readRefreshError } from '../../data/refreshError';
import { useSnapshot } from '../../data/source';

const selectAudit = (s: Snapshot) => s.reads.audit;

/** How the read of the packs' audit goes: what was done on a host through them is in it. */
export function useAudit(): {
  /** Whether the site has it, in Loki. */
  hasAudit: boolean;
  /** Why it has given nothing yet: an action may be missing. Null once it has answered. */
  silence: string | null;
  /** Why what it gave is old; null while the banner says it. */
  error: string | null;
} {
  const hasAudit = usePartState('loki') === 'read';
  const read = useSnapshot(selectAudit);
  return {
    hasAudit,
    silence: hasAudit && read.asOf === null ? noDataText({ read, source: 'Loki' }) : null,
    error: readRefreshError(read, 'Loki'),
  };
}
