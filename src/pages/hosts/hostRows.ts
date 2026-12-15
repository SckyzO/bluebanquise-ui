import { WORST_FIRST, worstFirst } from '../../app/watchList';
import type { Host } from '../../data/model';
import { NodesetError, expand } from '../../data/nodeset';
import type { PackState } from '../../data/wire';

const isState = (word: string): word is PackState => (WORST_FIRST as string[]).includes(word);

/** The states of the Hosts page's `state` parameter (`error,unknown`); none means every state. */
export function parseStates(param: string | null): Set<PackState> {
  return new Set((param ?? '').split(',').filter(isState));
}

// A link is no place for more than this: a longer value is ignored before it is expanded.
const NODES_PARAM_MAX = 2048;

/**
 * The hosts of the Hosts page's `nodes` parameter (`c[001-004]`). A parameter that is absent, does
 * not parse or names a host the inventory lacks (a hand-edited link, an old bookmark) is no set.
 */
export function parseNodesParam(param: string | null, known: ReadonlySet<string>): string[] | null {
  if (param === null || param.length > NODES_PARAM_MAX) return null;
  let names: string[];
  try {
    names = expand(param);
  } catch (e) {
    if (e instanceof NodesetError) return null;
    throw e;
  }
  const hosts = [...new Set(names)];
  return hosts.length > 0 && hosts.every((name) => known.has(name)) ? hosts : null;
}

/**
 * The hosts in the picked states (every host when none is picked) and in the node set (every host
 * when there is none), worst first, then by name.
 */
export function hostsInStates(
  hosts: Host[],
  states: Set<PackState>,
  nodes: string[] | null = null
): Host[] {
  const inSet = nodes === null ? null : new Set(nodes);
  return hosts
    .filter(
      (h) => (states.size === 0 || states.has(h.fed)) && (inSet === null || inSet.has(h.name))
    )
    .sort(worstFirst);
}
