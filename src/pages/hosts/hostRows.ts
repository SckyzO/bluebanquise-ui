import { WORST_FIRST, worstFirst } from '../../app/watchList';
import type { Host } from '../../data/model';
import type { PackState } from '../../data/wire';

const isState = (word: string): word is PackState => (WORST_FIRST as string[]).includes(word);

/** The states of the Hosts page's `state` parameter (`error,unknown`); none means every state. */
export function parseStates(param: string | null): Set<PackState> {
  return new Set((param ?? '').split(',').filter(isState));
}

/** The `state` parameter of a set of states, worst first. */
export function statesParam(states: Set<PackState>): string {
  return WORST_FIRST.filter((s) => states.has(s)).join(',');
}

/** The hosts in the picked states (every host when none is picked), worst first, then by name. */
export function hostsInStates(hosts: Host[], states: Set<PackState>): Host[] {
  return hosts.filter((h) => states.size === 0 || states.has(h.fed)).sort(worstFirst);
}
