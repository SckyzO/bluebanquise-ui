// What the band "Since your visit" counts (spec §2): the news since the last "Mark as read", or of
// the last 24 hours with none. Counts only: the band shows no free text. The band and the
// Overview's handover line (spec §10) say it in the same words, from `handoverText`.
import { formatWhen } from '../../app/time';
import type { Board, Snapshot } from '../../data/model';
import type { Can } from '../../data/source';
import { backRowsOf, hostsInItems } from './backToday';
import { hasBack, type JournalPeriod } from './params';
import { missingTitle, type Missing } from './missing';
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

/** Where the band starts, and Now with ?since=visit: the last visit, else 24 hours before `now`. */
export function sinceOf(board: Board, now: number): number {
  return board.me.lastVisit ?? now - DAY;
}

/**
 * An issue that started after `since`, as the band counts it and Now marks it "New": by the
 * signals that name it, not by its age, as a node drained for weeks that goes down is news. A visit
 * at T has read what started at T. A time that is the snapshot's, for want of one, does not say when
 * the issue started: a viewer's board has no first-seen time to settle it, so its untimed issues
 * would be new at every visit. A maintenance is planned work, not news.
 */
export function isNewSince(item: Item, since: number): boolean {
  if (item.kind !== 'issue') return false;
  const times = [...item.signals.values()].filter((s) => !s.atIsFallback).map((s) => s.at);
  return times.length > 0 && Math.min(...times) > since;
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

/** One count of the band: the number, then its words, and where it leads. */
export interface HandoverCount {
  key: 'issues' | 'returned' | 'notes' | 'maintenances';
  count: number;
  /** For one or for several: "new issue", "new issues", "returned to production". */
  words: string;
  /** Null for a viewer's notes and maintenances: the Journal is locked, so they are plain text. */
  href: string | null;
}

/** The counts of what was done by actions sent through BBUI: said only where it sends them (`hasBack`). */
const FROM_ACTIONS: ReadonlySet<HandoverCount['key']> = new Set(['returned', 'maintenances']);

/** What the band says, and the Overview's handover line with it. */
export interface HandoverText {
  /** Its window, which names the region: "Since your visit", "In the last 24 hours". */
  name: string;
  /** Before the counts: "Since your visit, 10 Dec 17:00 UTC", or "In the last 24 hours". */
  since: string;
  /** The counts above 0, in the band's order. */
  counts: HandoverCount[];
  /**
   * What it says with no count: "Nothing new since your visit", or, where the returns cannot be
   * said, "No new issue or note since your visit"; while a source of Now has no fresh data, its name
   * and since when.
   */
  nothing: string;
}

/**
 * The band's words for `handover`, with their links (spec §2), so the band and the Overview line
 * (spec §10) never say it two ways. New issues open Now with ?since=visit, returns its Back stage.
 * Notes and maintenances open the Journal from the visit + 1 ms (the board counts entries strictly
 * after it), or on its last 24 hours with no visit, as the Journal names any `?since` "Since your
 * visit"; with `canRead` false (a viewer) they lead nowhere, and a note's text is never shown.
 * Where the source sends no action (`hasBack`), returns and maintenances started are left out, and
 * no news is said of the issues and the notes alone. `missing` is a source of the issues with no
 * fresh data: what came is still news, but no news is not said.
 */
export function handoverText(
  handover: Handover,
  canRead: boolean,
  now: number,
  timeZone: string | undefined,
  can: Pick<Can, 'store' | 'actions'>,
  missing: Missing | null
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
      words: 'returned to production',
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
    name: fromVisit ? 'Since your visit' : 'In the last 24 hours',
    since: fromVisit
      ? `Since your visit, ${formatWhen(since, now, timeZone)}`
      : 'In the last 24 hours',
    // A count of 0 is left out.
    counts: all.filter((c) => c.count > 0 && (back || !FROM_ACTIONS.has(c.key))),
    nothing:
      missing !== null
        ? missingTitle(missing, now, timeZone)
        : `${back ? 'Nothing new' : 'No new issue or note'} ${fromVisit ? 'since your visit' : 'in the last 24 hours'}`,
  };
}
