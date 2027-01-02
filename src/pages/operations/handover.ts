// What is new since the last "Mark as seen", or in the last 24 hours with none: its counts, their
// words and their links, and the new issues (`useNews`).
import { formatWhen } from '../../app/time';
import type { Board, Snapshot } from '../../data/model';
import type { Can } from '../../data/source';
import { backRowsOf, hostsInItems } from './backToday';
import { hasBack, type JournalPeriod } from './params';
import type { Item } from './types';

const DAY = 86_400_000;

export interface Handover {
  /** The last visit, else 24 hours before the snapshot. */
  since: number;
  /** `since` is the last visit, not 24 hours ago. */
  fromVisit: boolean;
  /** The issues, Detected and Assigned, that started after `since`. */
  newIssues: number;
  /** The Back today rows from `since`. */
  returned: number;
  /** What others wrote, as the board counts it: notes, and maintenances started. */
  notes: number;
  maintenances: number;
}

/** Where the news starts, and Now with ?since=visit: the last visit, else 24 hours before `now`. */
export function sinceOf(board: Board, now: number): number {
  return board.me.lastVisit ?? now - DAY;
}

/**
 * When an issue became news: by the signals that name it, not by its age, as a node drained for
 * weeks that goes down is news. Null when nobody knows: a time that is the snapshot's, for want of
 * one, does not say when the issue started. A viewer's board has no first-seen time to settle it, so
 * its untimed issues would be new at every visit. Null for a maintenance: planned work, not news.
 */
function newsTimeOf(item: Item): number | null {
  if (item.kind !== 'issue') return null;
  const times = [...item.signals.values()].filter((s) => !s.atIsFallback).map((s) => s.at);
  return times.length > 0 ? Math.min(...times) : null;
}

/** What is counted as new, and marked "New" in Now. A visit at T has read what started at T. */
export function isNewSince(item: Item, since: number): boolean {
  const at = newsTimeOf(item);
  return at !== null && at > since;
}

/** An issue of the news, with no free text for a viewer. */
export interface NewIssue {
  hosts: string[];
  title: string;
  /** When it became news, which is not the age of its oldest signal. */
  at: number;
}

/** The new issues, the newest first. */
export function newIssuesOf(items: readonly Item[], since: number, canRead: boolean): NewIssue[] {
  return items
    .flatMap((item): NewIssue[] => {
      const at = newsTimeOf(item);
      const title = canRead ? item.title : item.publicTitle;
      return at !== null && at > since ? [{ hosts: item.hosts, title, at }] : [];
    })
    .sort((a, b) => b.at - a.at);
}

export function handoverOf(
  items: readonly Item[],
  board: Board,
  snapshot: Pick<Snapshot, 'now' | 'hosts' | 'sources'>
): Handover {
  const since = sinceOf(board, snapshot.now);
  const inItem = hostsInItems(items);
  return {
    since,
    fromVisit: board.me.lastVisit !== null,
    newIssues: items.filter((i) => isNewSince(i, since)).length,
    returned: backRowsOf(board, snapshot, inItem, since).length,
    notes: board.sinceLastVisit.notes,
    maintenances: board.sinceLastVisit.maintenances,
  };
}

/** One count of the news: the number, then its words, and where it leads. */
export interface HandoverCount {
  key: 'issues' | 'returned' | 'notes' | 'maintenances';
  count: number;
  /** For one or for several: "new issue", "new issues", "back in production". */
  words: string;
  /** Null for a viewer's notes and maintenances: the Journal is locked, so they are plain text. */
  href: string | null;
}

/** The counts of what was done by actions sent through BBUI: said only where it sends them (`hasBack`). */
const FROM_ACTIONS: ReadonlySet<HandoverCount['key']> = new Set(['returned', 'maintenances']);

/** What is new, in words. */
export interface HandoverText {
  /** "New since 10 Dec 17:00 UTC", or "New in the last 24 hours". */
  title: string;
  /** The counts above 0: the issues, the returns, the notes, the maintenances started. */
  counts: HandoverCount[];
}

/**
 * The words of `handover`, with their links, written once for every place that says what is new.
 * New issues open Now with ?since=visit, returns its Back stage. Notes and maintenances open the
 * Journal from the visit + 1 ms (the board counts entries strictly after it), or on its last 24
 * hours with no visit, as the Journal names any `?since` "Since your visit"; with `canRead` false (a
 * viewer) they lead nowhere, and a note's text is never shown. Where the source sends no action
 * (`hasBack`), returns and maintenances started are left out.
 */
export function handoverText(
  handover: Handover,
  canRead: boolean,
  now: number,
  timeZone: string | undefined,
  can: Pick<Can, 'actions'>
): HandoverText {
  const { since, fromVisit } = handover;
  const back = hasBack(can);
  const journal = (kind: 'notes' | 'maintenances') =>
    canRead
      ? `/operations?${new URLSearchParams({
          tab: 'journal',
          kind,
          ...(fromVisit
            ? { since: new Date(since + 1).toISOString() }
            : { period: '24h' satisfies JournalPeriod }),
        })}`
      : null;
  const all: HandoverCount[] = [
    {
      key: 'issues',
      count: handover.newIssues,
      words: handover.newIssues === 1 ? 'new issue' : 'new issues',
      href: '/operations?since=visit',
    },
    {
      key: 'returned',
      count: handover.returned,
      words: 'back in production',
      href: '/operations?since=visit&stage=back',
    },
    {
      key: 'notes',
      count: handover.notes,
      words: handover.notes === 1 ? 'note' : 'notes',
      href: journal('notes'),
    },
    {
      key: 'maintenances',
      count: handover.maintenances,
      words: handover.maintenances === 1 ? 'maintenance started' : 'maintenances started',
      href: journal('maintenances'),
    },
  ];
  return {
    title: fromVisit ? `New since ${formatWhen(since, now, timeZone)}` : 'New in the last 24 hours',
    // A count of 0 is left out.
    counts: all.filter((c) => c.count > 0 && (back || !FROM_ACTIONS.has(c.key))),
  };
}
