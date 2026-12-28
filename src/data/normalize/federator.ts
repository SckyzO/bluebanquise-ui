// The federator's list of hosts, and what it says of one.
import type { InventoryHost } from '../model';
import type { FederatorHosts, FederatorInterface } from '../wire';

/** What starts the group of a rack: `Host.rack` is the rest of its name. */
export const RACK_PREFIX = 'rack_';

/**
 * The hosts of `GET /webui/cluster/api/hosts`. The rack, the hardware and the OS come from the
 * groups, the first of each kind: all three are null while the federator does not give the groups.
 * It gives no address and no GPU.
 */
export function fromFederator(answer: FederatorHosts): InventoryHost[] {
  return answer.hosts.map(({ host, group, groups = [] }) => {
    const first = (prefix: string) => groups.find((g) => g.startsWith(prefix)) ?? null;
    return {
      name: host,
      group,
      hw: first('hw_'),
      os: first('os_'),
      rack: first(RACK_PREFIX)?.slice(RACK_PREFIX.length) ?? null,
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
