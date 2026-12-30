// What a large cluster is read by, in place of its hosts: a rack, or a slice of the names that have
// no rack.
import { fold } from './nodeset';
import type { Host } from './model';
import { inMaintenance } from './production';

/** The most hosts of a slice: about a rack of them. */
export const SLICE_SIZE = 32;

export interface Unit {
  kind: 'rack' | 'slice';
  /** "r05", or the folded names of the slice: "c[065-096]". A slice is never called a rack. */
  name: string;
  hosts: Host[];
}

/**
 * Whether `n` hosts of a rack of `size` are the rack: a share strictly above `percent`. A rack of
 * one host never is, since its name says as much.
 */
export const isWhole = (n: number, size: number, percent: number): boolean =>
  size > 1 && n * 100 > percent * size;

/**
 * Whether a node is down: Slurm says so, or drains it and hears nothing from it. A site's `on_fail`
 * drains the nodes of a rack that falls, and they are down all the same. Not under a maintenance,
 * where someone may well have stopped it.
 */
export const isNodeDown = (host: Host): boolean =>
  host.slurm === 'down' || (host.notResponding && !inMaintenance(host));

/**
 * The natural order of names: r9 before r10. One collator for them all: `localeCompare` makes its
 * own at each call, too slow on 10,000 names.
 */
export const { compare } = new Intl.Collator(undefined, { numeric: true });

/** The first of the names in natural order, null when all are. */
export const firstOf = (names: readonly (string | null)[]): string | null =>
  names.reduce<string | null>(
    (first, name) =>
      name !== null && name !== first && (first === null || compare(name, first) < 0)
        ? name
        : first,
    null
  );

const lettersOf = (name: string): string => /^\D*/.exec(name)![0];

/**
 * By island, the hosts that have none last, then by function group, then by name: where the names of
 * two groups alternate, the group first, or each slice would be a few hosts, whole when they are down.
 */
const bySlice = (a: Host, b: Host): number =>
  Number(a.island === null) - Number(b.island === null) ||
  compare(a.island ?? '', b.island ?? '') ||
  compare(a.group, b.group) ||
  compare(a.name, b.name);

const isSameSlice = (a: Host, b: Host): boolean =>
  a.island === b.island && a.group === b.group && lettersOf(a.name) === lettersOf(b.name);

/**
 * The racks in natural order, r9 before r10, then the slices of the hosts that have none. A slice
 * stays in one island, one function group and one run of names.
 */
export function unitsOf(hosts: readonly Host[]): Unit[] {
  const racks = new Map<string, Host[]>();
  const others: Host[] = [];
  for (const host of hosts) {
    if (host.rack === null) others.push(host);
    else {
      const rack = racks.get(host.rack);
      if (rack === undefined) racks.set(host.rack, [host]);
      else rack.push(host);
    }
  }
  const slices: Host[][] = [];
  for (const host of others.sort(bySlice)) {
    const slice = slices.at(-1);
    if (slice === undefined || slice.length === SLICE_SIZE || !isSameSlice(slice[0]!, host)) {
      slices.push([host]);
    } else slice.push(host);
  }
  return [
    ...[...racks]
      .sort(([a], [b]) => compare(a, b))
      .map(([name, list]): Unit => ({ kind: 'rack', name, hosts: list })),
    ...slices.map((list): Unit => ({
      kind: 'slice',
      name: fold(list.map((h) => h.name)),
      hosts: list,
    })),
  ];
}
