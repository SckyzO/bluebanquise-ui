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

/**
 * The node set of the form after a click on a node of the map: the node leaves the set when it is
 * in it, joins it when it is not. A set that does not parse is replaced by the node alone: the
 * click is what the user asks for now.
 */
export function toggleNode(input: string, name: string): string {
  let names: string[] = [];
  if (input.trim() !== '') {
    try {
      names = [...new Set(expand(input))];
    } catch (e) {
      if (!(e instanceof NodesetError)) throw e;
      return name;
    }
  }
  return fold(names.includes(name) ? names.filter((n) => n !== name) : [...names, name]);
}
