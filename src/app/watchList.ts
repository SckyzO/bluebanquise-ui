import type { Host } from '../data/model';
import type { PackState } from '../data/wire';

/** The federated states, worst first: the order the watch list and the Hosts page sort by. */
export const WORST_FIRST: PackState[] = ['error', 'unknown', 'maintenance', 'ok'];

/** The `state` parameter of the Hosts page for a set of states, worst first. */
export function statesParam(states: Set<PackState>): string {
  return WORST_FIRST.filter((s) => states.has(s)).join(',');
}

/** The states that put a host on the watch list. */
export const NEEDS_A_LOOK = new Set<PackState>(['error', 'unknown', 'maintenance']);

/** Worst state first, then by name. */
export const worstFirst = (a: Host, b: Host) =>
  WORST_FIRST.indexOf(a.fed) - WORST_FIRST.indexOf(b.fed) || a.name.localeCompare(b.name);

/** The hosts that are not OK, the worst first, then by name: at most `limit` of them. */
export function watchList(hosts: Host[], limit = 6): Host[] {
  return hosts
    .filter((h) => NEEDS_A_LOOK.has(h.fed))
    .sort(worstFirst)
    .slice(0, limit);
}
