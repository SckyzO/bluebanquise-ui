import { beforeEach, describe, expect, it } from 'vitest';
import type { FederatorHost, FederatorHosts } from '../../../src/data/wire';
import { groupsOf } from '../../../src/sim/checks';
import { createProposed } from '../proposed';
import { FEDERATOR_ROUTES } from './federator';
import { packServer } from './testing';

const proposed = createProposed(true);
const cluster = packServer('cluster', FEDERATOR_ROUTES(proposed));

beforeEach(() => proposed.set(true));

const inventory = (name: string) => cluster.world.byName.get(name)!.inv;
const groups = (name: string) => [...groupsOf(inventory(name))].sort();

describe('the hosts', () => {
  const hosts = async () =>
    (await cluster.call('GET', 'api/hosts', { as: 'akim' })).json() as FederatorHosts;

  it('gives a viewer the 488 hosts by name, with their groups', async () => {
    const res = await cluster.call('GET', 'api/hosts', { as: 'akim' });
    expect(res.status).toBe(200);
    const list = (res.json() as FederatorHosts).hosts;
    expect(list).toHaveLength(488);
    const names = list.map((h) => h.host);
    expect(names).toEqual([...names].sort());
    for (const entry of list) {
      const { host } = entry;
      expect(entry).toEqual({ host, group: inventory(host).group, groups: groups(host) });
    }
    const c017 = list.find((h) => h.host === 'c017');
    expect(c017?.groups).toHaveLength(4);
    expect(c017?.groups).toEqual(
      expect.arrayContaining(['fn_compute', 'hw_supermicro_as2125', 'os_rocky9'])
    );
  });

  it('leaves the groups out while the proposals are off, until they are on again', async () => {
    proposed.set(false);
    const list = (await hosts()).hosts;
    expect(list).toHaveLength(488);
    expect(list.every((h) => !('groups' in h))).toBe(true);
    expect(list.find((h) => h.host === 'c017')).toEqual({ host: 'c017', group: 'fn_compute' });
    proposed.set(true);
    expect((await hosts()).hosts[0].groups).toBeDefined();
  });
});

describe('a host', () => {
  it('gives an operator its groups and interfaces, whether the proposals are on or off', async () => {
    const { ip, ibIp } = inventory('c017');
    expect(ibIp).not.toBeNull();
    const c017: FederatorHost = {
      host: 'c017',
      group: 'fn_compute',
      groups: groups('c017'),
      network_interfaces: [
        { interface: 'eno1', ip4: ip!, network: 'net-admin' },
        { interface: 'ib0', ip4: ibIp!, network: 'net-ib' },
      ],
    };
    for (const on of [true, false]) {
      proposed.set(on);
      const res = await cluster.call('GET', 'api/hosts/c017');
      expect(res.status).toBe(200);
      expect(res.json()).toEqual(c017);
    }
  });

  it('gives eno1 only for a host without InfiniBand', async () => {
    const { name, ip } = cluster.world.hosts.find((h) => h.inv.ibIp === null)!.inv;
    const host = (await cluster.call('GET', `api/hosts/${name}`)).json() as FederatorHost;
    expect(host.network_interfaces).toEqual([{ interface: 'eno1', ip4: ip, network: 'net-admin' }]);
  });

  it('refuses a viewer with 403', async () => {
    const res = await cluster.call('GET', 'api/hosts/c017', { as: 'akim' });
    expect(res.status).toBe(403);
    expect(res.json()).toEqual({ error: 'operator level needed, akim is viewer' });
  });

  it('answers a host the inventory does not have with 404', async () => {
    const res = await cluster.call('GET', 'api/hosts/zz9');
    expect(res.status).toBe(404);
    expect(res.json()).toEqual({ error: 'zz9 is not in the inventory' });
  });
});

it('never names a BMC', async () => {
  for (const path of ['api/hosts', 'api/hosts/c017']) {
    const { status, text } = await cluster.call('GET', path);
    expect(status).toBe(200);
    expect(text).not.toMatch(/bmc/i);
    expect(text).not.toContain(inventory('c017').bmcIp);
  }
});

describe('a write', () => {
  const refused = (job: string) =>
    `AUDIT user="jdoe" pack="cluster" action="POST /api/hosts" hosts="" result="refused" job="${job}" message="POST, PUT, PATCH and DELETE requests must be sent as JSON (Content-Type: application/json)"`;
  const form = { body: 'a=b', type: 'text/plain' };

  it('prints one AUDIT line when it is refused, and leaves the journal and the log alone', async () => {
    const before = cluster.lines();
    const res = await cluster.call('POST', 'api/hosts', form);
    expect(res.status).toBe(415);
    expect(cluster.printed).toEqual([refused('')]);
    expect(cluster.log).toEqual([]);
    expect(cluster.lines()).toEqual(before);
    expect(cluster.afterWrite).not.toHaveBeenCalled();
  });

  it('keeps that line whole when the job holds a quote', async () => {
    await cluster.call('POST', 'api/hosts', {
      ...form,
      headers: { 'X-BlueBanquise-Job': 'a"b' },
    });
    expect(cluster.printed).toEqual([refused('a\\"b')]);
  });

  it('has no route', async () => {
    const res = await cluster.call('POST', 'api/hosts', { json: {} });
    expect(res.status).toBe(405);
  });
});
