// Back today (spec §4): the nodes an End maintenance or a Resume brought back to production. The
// packs keep no "back" event, so the rows come from the board's returns, checked against the packs
// now.
import { isReturn } from '../../data/journalKinds';
import type { Board, Snapshot } from '../../data/model';
import { productionOf } from '../../data/production';
import type { BackRow, Item } from './types';

/** Every node of the items, issues and maintenances alike: a node in an item is not back. */
export function hostsInItems(items: readonly Item[]): Set<string> {
  return new Set(items.flatMap((i) => i.hosts));
}

/**
 * The rows of the returns at or after `from` (midnight, or the last visit): their nodes that are in
 * production now and in no item, each node once, in its newest return. A return left with no node
 * is no row. The key, `back:<entry id>`, carries no free text; the title is null on a viewer's
 * board. Newest first.
 */
export function backRowsOf(
  board: Board,
  snapshot: Pick<Snapshot, 'hosts' | 'sources'>,
  inItem: ReadonlySet<string>,
  from: number
): BackRow[] {
  const hostByName = new Map(snapshot.hosts.map((h) => [h.name, h]));
  // A node the inventory lost, or whose state is unknown, is not known to be back.
  const inProduction = (name: string) => {
    const host = hostByName.get(name);
    if (host === undefined) return false;
    return productionOf({ detail: { host }, sources: snapshot.sources }).state === 'in';
  };
  const met = new Set<string>();
  const rows: BackRow[] = [];
  // `board.back` is newest first: the first return met on a node is its newest.
  for (const e of board.back) {
    // By name whatever the kind: a plan's ending writes its returns as plan entries.
    if (e.at < from || !isReturn(e.action)) continue;
    const hosts = e.hosts.filter(
      (name) => !met.has(name) && !inItem.has(name) && inProduction(name)
    );
    for (const name of e.hosts) met.add(name);
    if (hosts.length === 0) continue;
    rows.push({
      key: `back:${e.id}`,
      hosts,
      title: e.title,
      by: e.by,
      at: e.at,
      outSince: e.outSince,
    });
  }
  return rows;
}

/** The median time out of production of the rows whose time out is known; null with none. */
export function medianOut(rows: readonly BackRow[]): number | null {
  const outs = rows
    .flatMap((r) => (r.outSince === null ? [] : [r.at - r.outSince]))
    .sort((a, b) => a - b);
  if (outs.length === 0) return null;
  const mid = outs.length >> 1;
  return outs.length % 2 === 1 ? outs[mid]! : (outs[mid - 1]! + outs[mid]!) / 2;
}
