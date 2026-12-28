import { WORST_FIRST, worstFirst } from '../../app/watchList';
import type { Host } from '../../data/model';
import { readNodeset } from '../../data/nodeset';
import type { PackState } from '../../data/wire';

const isState = (word: string): word is PackState => (WORST_FIRST as string[]).includes(word);

/** The states of the Hosts page's `state` parameter (`error,unknown`); none means every state. */
export function parseStates(param: string | null): Set<PackState> {
  return new Set((param ?? '').split(',').filter(isState));
}

/**
 * The hosts a `nodes` parameter (`c[001-004]`) names. A parameter that is absent, too long or does
 * not parse is no set. It is read on its own, so a tick of the inventory does not read it again.
 */
export function parseNodesParam(param: string | null): string[] | null {
  const read = readNodeset(param ?? '');
  if ('error' in read || read.hosts.length === 0) return null;
  return [...new Set(read.hosts)];
}

/**
 * The hosts of the set that are in the inventory: none of them may be (an old link, a saved filter),
 * which is not the same as no set.
 */
export function inInventory(names: string[] | null, known: ReadonlySet<string>): string[] | null {
  return names === null ? null : names.filter((name) => known.has(name));
}

/**
 * The hosts in the picked states (every host when none is picked), in the node set and among the
 * members of the group (every host when there is none), worst first, then by name.
 */
export function hostsInStates(
  hosts: Host[],
  states: Set<PackState>,
  nodes: string[] | null = null,
  members: ReadonlySet<string> | null = null
): Host[] {
  const inSet = nodes === null ? null : new Set(nodes);
  return hosts
    .filter(
      (h) =>
        (states.size === 0 || states.has(h.fed)) &&
        (inSet === null || inSet.has(h.name)) &&
        (members === null || members.has(h.name))
    )
    .sort(worstFirst);
}
