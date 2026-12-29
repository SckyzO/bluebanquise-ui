import { NODESET_TEXT_MAX } from '../../data/nodeset';

/**
 * The page of one host, for whoever can read it, or the list of several, for everyone; null when
 * there is none. `set` is `hosts`, folded.
 */
export function pageOf(hosts: readonly string[], set: string, canRead: boolean): string | null {
  if (hosts.length === 1) return canRead ? `/hosts/${set}` : null;
  // Hosts reads no longer set from its address.
  return set.length > NODESET_TEXT_MAX ? null : `/hosts?nodes=${encodeURIComponent(set)}`;
}

/**
 * Whether several nodes take more than `max` characters, folded: their place then says how many
 * they are, with `CountedSet`. One node keeps its name, cut. `set` is `hosts`, folded.
 */
export const isLongSet = (hosts: readonly string[], set: string, max: number): boolean =>
  hosts.length > 1 && set.length > max;
