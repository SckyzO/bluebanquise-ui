// What the band "Since your visit" counts (spec §2): the news since the last "Mark as read", or of
// the last 24 hours with none. Counts only: the band shows no free text.
import type { Board, Snapshot } from '../../data/model';
import { backRowsOf } from './backToday';
import type { Item } from './types';

const DAY = 86_400_000;

export interface Handover {
  /** The last visit, else 24 hours before the snapshot. */
  since: number;
  /** `since` is the last visit: "Since your visit", else "In the last 24 hours". */
  fromVisit: boolean;
  /** The issues, Detected and Taken, that started after `since`. */
  newIssues: number;
  /** The Back today rows from `since`. */
  returned: number;
  /** What others wrote, as the board counts it: notes, and maintenances started. */
  notes: number;
  maintenances: number;
}

export function handoverOf(
  items: readonly Item[],
  board: Board,
  snapshot: Pick<Snapshot, 'now' | 'hosts' | 'sources'>
): Handover {
  const visit = board.me.lastVisit;
  const since = visit ?? snapshot.now - DAY;
  const inItem = new Set(items.flatMap((i) => i.hosts));
  return {
    since,
    fromVisit: visit !== null,
    // A visit at T has read what started at T. A start that is the snapshot's time, for want of
    // one, does not say when the issue started: a viewer's board has no first-seen time to settle
    // it, so its untimed issues would be new at every visit.
    newIssues: items.filter((i) => i.kind === 'issue' && !i.startIsFallback && i.start > since)
      .length,
    returned: backRowsOf(board, snapshot, inItem, since).length,
    notes: board.sinceLastVisit.notes,
    maintenances: board.sinceLastVisit.maintenances,
  };
}
