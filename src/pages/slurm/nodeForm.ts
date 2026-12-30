import type { Host } from '../../data/model';
import { expand, fold, NodesetError } from '../../data/nodeset';

/**
 * The `accept` of `parseNodeset` for the Slurm form: a name must be a Slurm node of the inventory.
 * The message is the one the form shows.
 */
export function acceptSlurmNode(hosts: ReadonlyMap<string, Host>) {
  return (name: string): string | null => {
    const host = hosts.get(name);
    if (host === undefined) return `Not in the inventory: ${name}`;
    return host.slurm === null ? `Not Slurm nodes: ${name}` : null;
  };
}

/** The names of the node set of the form: none for a set that does not parse. */
export function namesOf(input: string): ReadonlySet<string> {
  if (input.trim() === '') return new Set();
  try {
    return new Set(expand(input));
  } catch (e) {
    if (!(e instanceof NodesetError)) throw e;
    return new Set();
  }
}

/**
 * The node set of the form after a click on nodes of the map: they leave the set when it holds them
 * all, else they join it. A set that does not parse is replaced by them: the click is what the user
 * asks for now.
 */
export function toggleNodes(input: string, names: readonly string[]): string {
  const now = namesOf(input);
  if (!names.every((name) => now.has(name))) return fold([...new Set([...now, ...names])]);
  const out = new Set(names);
  return fold([...now].filter((name) => !out.has(name)));
}

export const toggleNode = (input: string, name: string): string => toggleNodes(input, [name]);

/** Whether the form holds these nodes, and no other. */
export const isPicked = (picked: ReadonlySet<string>, names: readonly string[]): boolean =>
  picked.size === names.length && names.every((name) => picked.has(name));

/** The node set of the form after a Pick: these nodes in place of what it held, or none of them. */
export const pickNodes = (input: string, names: readonly string[]): string =>
  isPicked(namesOf(input), names) ? '' : fold([...names]);
