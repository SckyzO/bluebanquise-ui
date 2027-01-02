// What the Now tab does with its rows: their default order and action, and the filters of the
// toolbar. A viewer's search reads the public titles only (types.ts).
import { fold } from '../../data/nodeset';
import type { NowFilters } from './params';
import type { Holder, Row, Who } from './stages';
import type { Stage } from './types';

/** Detected, Assigned, In maintenance, Back today: the default order, and the Stage column's. */
export const STAGE_ORDER: Record<Stage, number> = {
  detected: 0,
  taken: 1,
  maintenance: 2,
  back: 3,
};

/** What a viewer reads in What for a return, whose title is free text. */
export const BACK_TITLE = 'Back in production';

/** Most nodes first, then by name. */
export function byHolders(a: Holder, b: Holder): number {
  return b.count - a.count || (a.user < b.user ? -1 : a.user > b.user ? 1 : 0);
}

/** The holders by name, the reader as "you": "jdoe", "alice and you", "jdoe, alice and 2 more". */
export function holderNames(holders: readonly Holder[]): string {
  const names = holders.map((h) => (h.mine ? 'you' : h.user));
  if (names.length <= 2) return names.join(' and ');
  return `${names.slice(0, 2).join(', ')} and ${names.length - 2} more`;
}

/**
 * Stage, then rank, then the oldest: the unclaimed first, the worst first. A row's nodes are its
 * own, so its first node settles a tie, never its cause, which a viewer must not be sorted on.
 */
export function byDefaultOrder(a: Row, b: Row): number {
  return (
    STAGE_ORDER[a.stage] - STAGE_ORDER[b.stage] ||
    (a.item?.rank ?? 0) - (b.item?.rank ?? 0) ||
    a.at - b.at ||
    (a.hosts[0] < b.hosts[0] ? -1 : a.hosts[0] > b.hosts[0] ? 1 : 0)
  );
}

const holdsRacks = (row: Row) => row.item !== null && row.item.racks.length > 0;

/** The stage first, as Now; in each, the whole racks, then the rank, the most nodes and the oldest. */
export function byLargeOrder(a: Row, b: Row): number {
  return (
    STAGE_ORDER[a.stage] - STAGE_ORDER[b.stage] ||
    Number(holdsRacks(b)) - Number(holdsRacks(a)) ||
    (a.item?.rank ?? 0) - (b.item?.rank ?? 0) ||
    b.hosts.length - a.hosts.length ||
    byDefaultOrder(a, b)
  );
}

/**
 * Detected, or the part of an Assigned item nobody holds (Group by): Assign to me, on those nodes.
 * `finish`, a one-node maintenance ready to finish on a source that can act: Finish. Every node
 * someone else's: Reassign…. Nothing otherwise, nor while the store has not said who holds them.
 */
export function actionOf(stage: Stage, who: Who, finish: boolean): Row['action'] {
  // A whole Assigned item has a holder: an Assigned row with none is a part of one.
  if (stage === 'detected' || (stage === 'taken' && who.holders.length === 0)) {
    return who.unknown ? null : 'take';
  }
  if (stage === 'back') return null;
  if (finish) return 'finish';
  const others = who.holders.reduce((n, h) => (h.mine ? n : n + h.count), 0);
  return others === who.total ? 'takeOver' : null;
}

/** What the row says in What, as the search reads it: the public title for a viewer. */
export function titleOf(row: Row, canRead: boolean): string {
  if (row.item !== null) return canRead ? row.item.title : row.item.publicTitle;
  return (canRead && row.back?.title) || BACK_TITLE;
}

// An item, Back today aside, with no claimed node, once the store has said so.
const isUnclaimed = (row: Row) =>
  row.stage !== 'back' && row.who.holders.length === 0 && !row.who.unknown;

const namesOf = (who: Who) => [
  ...who.holders.map((h) => h.user),
  ...(who.startedBy === null ? [] : [who.startedBy]),
];

/** A node, also inside the folded set; the title, the public one for a viewer; a name in Who. */
function matches(row: Row, q: string, canRead: boolean): boolean {
  const has = (text: string) => text.toLowerCase().includes(q);
  return (
    row.hosts.some(has) ||
    has(fold(row.hosts)) ||
    has(titleOf(row, canRead)) ||
    namesOf(row.who).some(has)
  );
}

/** The toolbar's filters, as the address gives them. */
export type RowFilter = Pick<NowFilters, 'who' | 'stage' | 'q'>;

export function filterRows(rows: readonly Row[], f: RowFilter, canRead: boolean): Row[] {
  const q = f.q.trim().toLowerCase();
  return rows.filter(
    (row) =>
      (f.who === 'all' || (f.who === 'mine' ? row.who.mine : isUnclaimed(row))) &&
      (f.stage === null || row.stage === f.stage) &&
      (q === '' || matches(row, q, canRead))
  );
}

/** The counts of the who control: "All 12", "Mine 2", "Unassigned 5". */
export function whoCounts(rows: readonly Row[]): { all: number; mine: number; unclaimed: number } {
  return {
    all: rows.length,
    mine: rows.filter((r) => r.who.mine).length,
    unclaimed: rows.filter(isUnclaimed).length,
  };
}

/** The row's nodes nobody holds, in inventory order: what Assign to me claims. */
export function freeHosts(row: Pick<Row, 'hosts' | 'who'>): string[] {
  const held = new Set(row.who.holders.flatMap((h) => h.hosts));
  return row.hosts.filter((h) => !held.has(h));
}
