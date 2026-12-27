import { Button, Link } from '@sckyzo/cosmos-react';
import { useRef, type ReactNode } from 'react';
import { useRole } from '../../app/role';
import { useTimeZone } from '../../app/time';
import { sayFailure } from '../../components/useStoreWrite';
import { useSnapshot, useSource } from '../../data/source';
import type { Snapshot } from '../../data/model';
import { STORE_NAME, waitingForStore } from '../../data/noData';
import { holds } from '../../data/normalize/parts';
import { handoverText, type Handover, type HandoverCount } from './handover';
import type { Missing } from './missing';

const selectNow = (s: Snapshot) => s.now;
const selectReads = (s: Snapshot) => s.reads;

/**
 * The news since the last "Mark as read", or of the last 24 hours with none, in the band's words
 * (`handoverText`), and what ends it on the right: the band's controls on Operations, a link to
 * Operations on the Overview (spec §10). `only` picks the counts it shows, all of them by default:
 * the Overview's line has the mockup's three. When those are 0 but another count is not, it shows
 * the band's counts: "Nothing new" only when the band has nothing either. A count of 0 is left out;
 * the number of each count is in bold, in its link, or plain text where it leads nowhere (a
 * viewer's notes and maintenances). `missing` is what leaves Now without its issues (`waiting`):
 * with no count, it takes the place of "Nothing new". So does a store that no longer gives its
 * board, silent or refusing the read: the last one may be without the news. Here alone, as Now's
 * rows keep that board. Nothing before the board has answered, which has the last visit.
 */
export function HandoverLine({
  handover,
  canRead,
  missing,
  only,
  children,
}: {
  handover: Handover;
  canRead: boolean;
  missing: Missing | null;
  only?: readonly HandoverCount['key'][];
  children: ReactNode;
}) {
  const { can } = useSource();
  const now = useSnapshot(selectNow);
  const reads = useSnapshot(selectReads);
  const timeZone = useTimeZone();
  if (waitingForStore(can, reads) !== null) return null;
  const { board } = reads;
  const oldBoard: Missing | null = holds(board.failure)
    ? { read: board, source: STORE_NAME, since: board.asOf }
    : null;
  const text = handoverText(handover, canRead, now, timeZone, can, missing ?? oldBoard);
  const { name, since, nothing } = text;
  const picked = only === undefined ? text.counts : text.counts.filter((c) => only.includes(c.key));
  const counts = picked.length > 0 ? picked : text.counts;

  return (
    <section
      // Named by its window, as its text: with no visit, the last 24 hours.
      aria-label={name}
      // Filled, with a subtle border and a muted lead: BB UI's neutral band.
      className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-(--color-border) bg-(--color-bg-panel) px-4 py-2 text-sm"
    >
      {counts.length > 0 && (
        <span className="text-xs text-(--color-text-secondary)">{`${since}:`}</span>
      )}
      <div className="flex flex-wrap gap-x-1">
        {counts.length === 0 ? (
          <span>{nothing}</span>
        ) : (
          // Commas between the counts, no " · ", each on the count it follows: the row's gap
          // spaces them.
          counts.map((c, i) => {
            const label = (
              <>
                <strong>{c.count}</strong> {c.words}
              </>
            );
            return (
              <span key={c.key}>
                {c.href === null ? <span>{label}</span> : <Link href={c.href}>{label}</Link>}
                {i < counts.length - 1 && ', '}
              </span>
            );
          })
        )}
      </div>
      <div className="ml-auto flex items-center gap-3">{children}</div>
    </section>
  );
}

/**
 * The band "Since your visit", under the header on every tab (spec §2), with "See what changed"
 * and "Mark as read". "Mark as read" is a personal marker, not an action on the cluster, so a
 * viewer may use it and it does not go through `useStoreWrite`: it sends one mark at a time, and a
 * toast says why one failed. The store keeps the visit: without one, no button.
 */
export function HandoverBand({
  handover,
  canRead,
  missing,
}: {
  handover: Handover;
  canRead: boolean;
  missing: Missing | null;
}) {
  const { store, can } = useSource();
  const { user } = useRole();
  const underWay = useRef(false);
  const markRead = async () => {
    if (underWay.current) return;
    underWay.current = true;
    try {
      await store.markRead(user);
    } catch (e) {
      if (!(e instanceof Error)) throw e;
      sayFailure(e, 'Not marked as read');
    } finally {
      underWay.current = false;
    }
  };
  return (
    <HandoverLine handover={handover} canRead={canRead} missing={missing}>
      <Link href="/operations?since=visit">
        See what changed <span aria-hidden="true">→</span>
      </Link>
      {can.store && (
        <Button size="sm" variant="secondary" onClick={markRead}>
          Mark as read
        </Button>
      )}
    </HandoverLine>
  );
}
