// The federator's list of hosts.
import type { InventoryHost } from '../model';
import type { FederatorHosts } from '../wire';

const RACK = 'rack_';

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
      rack: first(RACK)?.slice(RACK.length) ?? null,
      ip: null,
      ibIp: null,
      bmcIp: null,
    };
  });
}
