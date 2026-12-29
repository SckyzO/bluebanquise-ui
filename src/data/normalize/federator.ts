// The federator's list of hosts, and what it says of one.
import type { InventoryHost } from '../model';
import { islandsOf, racksOf, type GroupPrefixes } from '../racks';
import type { FederatorHosts, FederatorInterface } from '../wire';

/**
 * The hosts of `GET /webui/cluster/api/hosts`. The rack, the island, the hardware and the OS come
 * from the groups, by `prefixes` for the first two and the first of its kind for the others: all
 * are null while the federator does not give the groups. It gives no address and no GPU.
 */
export function fromFederator(answer: FederatorHosts, prefixes: GroupPrefixes): InventoryHost[] {
  const groupsOf = answer.hosts.map(({ groups = [] }) => groups);
  const racks = racksOf(groupsOf, prefixes.rack);
  const islands = islandsOf(groupsOf, prefixes.island);
  return answer.hosts.map(({ host, group, groups = [] }, i) => {
    const first = (prefix: string) => groups.find((g) => g.startsWith(prefix)) ?? null;
    return {
      name: host,
      group,
      hw: first('hw_'),
      os: first('os_'),
      rack: racks[i]?.name ?? null,
      rackGroup: racks[i]?.group ?? null,
      island: islands[i]?.name ?? null,
      ip: null,
      ibIp: null,
      bmcIp: null,
    };
  });
}

/**
 * The addresses of a host, from the interfaces of `GET /webui/cluster/api/hosts/<host>`: the first
 * that has one, the first of those that is InfiniBand's, and every interface, an address or not.
 */
export function addressesOf(
  interfaces: readonly FederatorInterface[]
): Pick<InventoryHost, 'ip' | 'ibIp' | 'interfaces'> {
  const used = interfaces.filter(({ ip4 }) => Boolean(ip4));
  const infiniband = used.find(({ interface: name }) => name.startsWith('ib'));
  return {
    ip: used[0]?.ip4 ?? null,
    ibIp: infiniband?.ip4 ?? null,
    interfaces: interfaces.map(({ interface: name, ip4 }) => ({ name, ip: ip4 ?? '' })),
  };
}
