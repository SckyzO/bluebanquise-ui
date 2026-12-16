// What the Now tab does with its rows: their default order and action, the filters of the toolbar,
// and Group by. A viewer's search reads the public titles only (types.ts).
import { fold } from '../../data/nodeset';
import type { NowFilters } from './params';
import type { Holder, Row, Who } from './stages';
import type { Stage } from './types';

const STAGE_ORDER: Record<Stage, number> = { detected: 0, taken: 1, maintenance: 2, back: 3 };

/** What a viewer reads in What for a return, whose title is free text. */
const BACK_TITLE = 'Back in production';

/** Most nodes first, then by name. */
export function byHolders(a: Holder, b: Holder): number {
  return b.count - a.count || (a.user < b.user ? -1 : a.user > b.user ? 1 : 0);
}

/**
 * Stage, then rank, then the oldest: the unclaimed first, the worst first. A row's nodes are its
 * own, so its first node settles a tie, never its key, which a viewer must not be sorted on.
 */
export function byDefaultOrder(a: Row, b: Row): number {
  return (
    STAGE_ORDER[a.stage] - STAGE_ORDER[b.stage] ||
    (a.item?.rank ?? 0) - (b.item?.rank ?? 0) ||
    a.at - b.at ||
    (a.hosts[0] < b.hosts[0] ? -1 : a.hosts[0] > b.hosts[0] ? 1 : 0)
  );
}

/**
 * Detected: Take it. A one-node maintenance ready to finish: Finish. Every node someone else's:
 * Take over. Nothing otherwise.
 */
export function actionOf(stage: Stage, who: Who, finish: boolean): Row['action'] {
  if (stage === 'detected') return 'take';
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

// An item, Back today aside, with no claimed node.
const isUnclaimed = (row: Row) => row.stage !== 'back' && row.who.holders.length === 0;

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

/** The counts of the who control: "All 12", "Mine 2", "Unclaimed 5". */
export function whoCounts(rows: readonly Row[]): { all: number; mine: number; unclaimed: number } {
  return {
    all: rows.length,
    mine: rows.filter((r) => r.who.mine).length,
    unclaimed: rows.filter(isUnclaimed).length,
  };
}

/** A row's nodes by the person who holds them, the nodes nobody holds last, under ''. */
function byPerson(row: Row): [string, string[]][] {
  const parts: [string, string[]][] = row.who.holders.map((h) => [h.user, h.hosts]);
  const held = new Set(row.who.holders.flatMap((h) => h.hosts));
  const free = row.hosts.filter((h) => !held.has(h));
  if (free.length > 0) parts.push(['', free]);
  return parts;
}

function byRack(row: Row, rackOf: (host: string) => string): [string, string[]][] {
  const racks = new Map<string, string[]>();
  for (const host of row.hosts) {
    const rack = rackOf(host);
    const hosts = racks.get(rack);
    if (hosts === undefined) racks.set(rack, [host]);
    else hosts.push(host);
  }
  return [...racks];
}

/** The part of a row on some of its nodes: the same item, its own Who and action. */
function partOf(row: Row, suffix: string, hosts: string[]): Row {
  const inPart = new Set(hosts);
  const holders = row.who.holders
    .map((h) => {
      const theirs = h.hosts.filter((name) => inPart.has(name));
      return { ...h, count: theirs.length, hosts: theirs };
    })
    .filter((h) => h.count > 0)
    .sort(byHolders);
  const who: Who = {
    holders,
    total: hosts.length,
    mine: row.stage !== 'back' && holders.some((h) => h.mine),
    startedBy: row.who.startedBy,
  };
  return {
    ...row,
    key: `${row.key}#${suffix}`,
    hosts,
    who,
    action: actionOf(row.stage, who, row.action === 'finish'),
  };
}

/**
 * Group by person or rack: a row whose nodes two people hold, or that two racks hold, becomes one
 * row per person or rack, with the same cause. `DataTable` has no grouped rows, and a row stays one
 * thing to act on. A row of one person or one rack stays as it is.
 */
export function splitRows(
  rows: readonly Row[],
  by: 'cause' | 'person' | 'rack',
  rackOf: (host: string) => string
): Row[] {
  if (by === 'cause') return [...rows];
  return rows.flatMap((row) => {
    const parts = by === 'person' ? byPerson(row) : byRack(row, rackOf);
    return parts.length < 2 ? [row] : parts.map(([suffix, hosts]) => partOf(row, suffix, hosts));
  });
}
