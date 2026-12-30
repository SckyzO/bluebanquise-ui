import type { Host } from '../../data/model';
import { compare, firstOf } from '../../data/units';
import type { PackState } from '../../data/wire';

export interface RackRow {
  rack: string;
  /** The first in natural order, for a rack of two islands; null when no host has one. */
  island: string | null;
  hosts: string[];
  /** The federated states its hosts are in. */
  counts: Partial<Record<PackState, number>>;
  notOk: number;
}

/** The share of the hosts of a rack that are not OK. */
export const shareNotOk = ({ notOk, hosts }: RackRow): number => notOk / hosts.length;

/**
 * A row per rack: the largest share not OK first, then the natural order of the names. `known`:
 * whether the states can be read. Until then no host is counted in one.
 */
export function rackRows(hosts: readonly Host[], known = true): RackRow[] {
  const racks = new Map<string, Host[]>();
  for (const host of hosts) {
    if (host.rack === null) continue;
    const rack = racks.get(host.rack);
    if (rack === undefined) racks.set(host.rack, [host]);
    else rack.push(host);
  }
  return [...racks]
    .map(([rack, list]): RackRow => {
      const counts: RackRow['counts'] = {};
      if (known) for (const { fed } of list) counts[fed] = (counts[fed] ?? 0) + 1;
      return {
        rack,
        island: firstOf(list.map((h) => h.island)),
        hosts: list.map((h) => h.name),
        counts,
        notOk: known ? list.length - (counts.ok ?? 0) : 0,
      };
    })
    .sort((a, b) => shareNotOk(b) - shareNotOk(a) || compare(a.rack, b.rack));
}
