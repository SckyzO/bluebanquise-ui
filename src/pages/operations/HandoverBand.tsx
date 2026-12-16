import { Button, Link } from '@sckyzo/cosmos-react';
import type { ReactNode } from 'react';
import { USER } from '../../app/role';
import { formatWhen, useTimeZone } from '../../app/time';
import { useSnapshot, useSource } from '../../data/source';
import type { Snapshot } from '../../data/model';
import type { Handover } from './handover';
import type { JournalPeriod } from './params';

const selectNow = (s: Snapshot) => s.now;

/** "4 new issues": the number in bold, then the words for one or for several. */
const plural = (n: number, one: string, many = one) => (
  <>
    <strong>{n}</strong> {n === 1 ? one : many}
  </>
);

/**
 * The band "Since your visit", under the header on every tab (spec §2): four counts since the last
 * "Mark as read", or of the last 24 hours with none. A count of 0 is left out. Notes and
 * maintenances open the Journal from the visit + 1 ms (the board counts entries strictly after
 * it), or on its last 24 hours with no visit, as the Journal names any `?since` "Since your
 * visit"; with `canRead` false (a viewer: the Journal is locked) they are plain text, and a note's
 * text is never shown. "Mark as read" is a personal marker, not an action on the cluster, so a
 * viewer may use it and it does not go through `useStoreWrite`.
 */
export function HandoverBand({ handover, canRead }: { handover: Handover; canRead: boolean }) {
  const { store } = useSource();
  const now = useSnapshot(selectNow);
  const timeZone = useTimeZone();
  const { since, fromVisit, newIssues, returned, notes, maintenances } = handover;

  const journal = (kind: 'notes' | 'maintenances') =>
    `/operations?${new URLSearchParams({
      tab: 'journal',
      kind,
      ...(fromVisit
        ? { since: new Date(since + 1).toISOString() }
        : { period: '24h' satisfies JournalPeriod }),
    })}`;

  const counts: { key: string; text: ReactNode; href: string | null }[] = [];
  if (newIssues > 0) {
    counts.push({
      key: 'issues',
      text: plural(newIssues, 'new issue', 'new issues'),
      href: '/operations?since=visit',
    });
  }
  if (returned > 0) {
    counts.push({
      key: 'returned',
      text: plural(returned, 'returned to production'),
      href: '/operations?since=visit&stage=back',
    });
  }
  if (notes > 0) {
    counts.push({
      key: 'notes',
      text: plural(notes, 'note', 'notes'),
      href: canRead ? journal('notes') : null,
    });
  }
  if (maintenances > 0) {
    counts.push({
      key: 'maintenances',
      text: plural(maintenances, 'maintenance started', 'maintenances started'),
      href: canRead ? journal('maintenances') : null,
    });
  }

  const lead = fromVisit
    ? `Since your visit, ${formatWhen(since, now, timeZone)}:`
    : 'In the last 24 hours:';
  let body: ReactNode;
  if (counts.length === 0) {
    body = (
      <span>{fromVisit ? 'Nothing new since your visit' : 'Nothing new in the last 24 hours'}</span>
    );
  } else {
    // Commas between the counts, no " · ", each on the count it follows: the row's gap spaces them.
    body = counts.map((c, i) => (
      <span key={c.key}>
        {c.href === null ? <span>{c.text}</span> : <Link href={c.href}>{c.text}</Link>}
        {i < counts.length - 1 && ', '}
      </span>
    ));
  }

  return (
    <section
      // Named by its window, as its text: with no visit, the last 24 hours.
      aria-label={fromVisit ? 'Since your visit' : 'In the last 24 hours'}
      // Filled, with a subtle border and a muted lead: BB UI's neutral band.
      className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-(--color-border) bg-(--color-bg-panel) px-4 py-2 text-sm"
    >
      {counts.length > 0 && <span className="text-xs text-(--color-text-secondary)">{lead}</span>}
      <div className="flex flex-wrap gap-x-1">{body}</div>
      <div className="ml-auto flex items-center gap-3">
        <Link href="/operations?since=visit">
          See what changed <span aria-hidden="true">→</span>
        </Link>
        <Button size="sm" variant="secondary" onClick={() => store.markRead(USER)}>
          Mark as read
        </Button>
      </div>
    </section>
  );
}
