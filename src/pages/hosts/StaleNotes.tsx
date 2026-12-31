import { RefreshError } from '../../components/RefreshError';
import type { Snapshot } from '../../data/model';
import { HOST_LIST, waitingForHosts } from '../../data/noData';
import { leftOutText, SUMMARY_READS } from '../../data/packs';
import { readRefreshError } from '../../data/refreshError';
import { useSnapshot } from '../../data/source';

/** The reads whose last answer the lists of the page show, and what each asks. */
const LIST_READS = [{ key: 'inventory', source: HOST_LIST }, ...SUMMARY_READS] as const;

const selectReads = (s: Snapshot) => s.reads;

/** What the states of a list do without, and what in it may be old. */
export function StaleNotes() {
  const reads = useSnapshot(selectReads);
  const leftOut = useSnapshot(leftOutText);
  return (
    <>
      {/* The banner says that what a pack gave may have changed: of its column, not of the state. */}
      {leftOut !== null && waitingForHosts(reads) === null && (
        <p className="text-sm">{`State without ${leftOut}`}</p>
      )}
      {/* What the list shows may be old. A silence is left to the banner. */}
      {LIST_READS.map(({ key, source }) => (
        <RefreshError key={key} error={readRefreshError(reads[key], source)} />
      ))}
    </>
  );
}
