import { groupsOf } from '../../../src/sim/checks';
import { required } from '../../../src/data/inventoryFacts';
import type { InventoryHost } from '../../../src/data/model';
import type { Proposed } from '../proposed';
import type { Route } from './router';

// The routes of bluebanquise-federator, under /webui/cluster/: the hosts of the inventory, and one
// host with its groups and network interfaces. Both are reads, and neither gives the BMC. The
// groups in the list are a field proposed to the federator (proposal 7 of lab/reference/README.md).

export type FederatorHosts = { hosts: { host: string; group: string; groups?: string[] }[] };
export type FederatorHost = {
  host: string;
  group: string;
  groups: string[];
  network_interfaces: { interface: string; ip4: string; network: string }[];
};

const sortedGroups = (inv: InventoryHost): string[] => [...groupsOf(inv)].sort();

function interfacesOf({ name, ip, ibIp }: InventoryHost): FederatorHost['network_interfaces'] {
  const ip4 = required(ip, `the address of ${name}`);
  const admin = { interface: 'eno1', ip4, network: 'net-admin' };
  return ibIp === null ? [admin] : [admin, { interface: 'ib0', ip4: ibIp, network: 'net-ib' }];
}

export const FEDERATOR_ROUTES = (proposed: Proposed): readonly Route[] => [
  {
    method: 'GET',
    path: 'api/hosts',
    level: 'viewer',
    run: ({ world }) => {
      const withGroups = proposed.on();
      const body: FederatorHosts = {
        hosts: [...world.byName.keys()].sort().map((host) => {
          const { inv } = world.byName.get(host)!;
          const entry = { host, group: inv.group };
          return withGroups ? { ...entry, groups: sortedGroups(inv) } : entry;
        }),
      };
      return { status: 200, body };
    },
  },
  {
    method: 'GET',
    path: 'api/hosts/:host',
    level: 'operator',
    run: ({ world, params: { host } }) => {
      const found = world.byName.get(host);
      if (found === undefined) {
        return { status: 404, body: { error: `${host} is not in the inventory` } };
      }
      const { inv } = found;
      const body: FederatorHost = {
        host,
        group: inv.group,
        groups: sortedGroups(inv),
        network_interfaces: interfacesOf(inv),
      };
      return { status: 200, body };
    },
  },
];
