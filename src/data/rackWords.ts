// Where a set of nodes is, in words: "in rack r05", "in 53 racks".
import type { Host } from './model';

type Placed = Pick<Host, 'name' | 'rack'>;

const READ = new WeakMap<readonly Placed[], ReadonlyMap<string, string | null>>();

/** The rack of each host, by its name. Built once for one array: the rows of a table all ask. */
export function rackOf(hosts: readonly Placed[]): ReadonlyMap<string, string | null> {
  const read = READ.get(hosts);
  if (read !== undefined) return read;
  const racks = new Map(hosts.map((h) => [h.name, h.rack]));
  READ.set(hosts, racks);
  return racks;
}

/**
 * "in rack r05", "in 53 racks"; null when one of the nodes has no rack, or is not in the inventory:
 * the racks would not say where they all are.
 */
export function rackWords(
  names: readonly string[],
  racks: ReadonlyMap<string, string | null>
): string | null {
  const found = new Set<string>();
  for (const name of names) {
    const rack = racks.get(name) ?? null;
    if (rack === null) return null;
    found.add(rack);
  }
  const [first] = found;
  if (first === undefined) return null;
  return found.size === 1 ? `in rack ${first}` : `in ${found.size} racks`;
}
