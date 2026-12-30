import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fold } from '../../src/data/nodeset';
import type { SlurmHosts } from '../../src/data/wire';
import { resume } from '../../src/sim/slurm-actions';
import { host } from '../../src/sim/world';
import { CLUSTER_NOW, MINUTE, PACKS_URL, startCluster, type Cluster } from '../testing/cluster';

const NODES = ['c001', 'c002', 'c003', 'c004'];
const SHORT = { endsAt: CLUSTER_NOW + 10 * MINUTE };
const SIGNED = 'PDU swap (plan p-1, alice)';
const LOGIN = { Authorization: `Basic ${btoa('bbui:bbui-pw')}` };

let cluster: Cluster;
/** The nodes that reboot, each with its reason when it is not the one that the packs give. */
let rebooting: Map<string, string | null>;
beforeEach(async () => {
  cluster = await startCluster();
  rebooting = new Map();
  cluster.site.intercept = async ({ path }) => {
    // Slurm forgets the reboot of a node that it resumes.
    if (path === 'slurm/api/resume') rebooting.clear();
    if (path !== 'slurm/api/hosts') return;
    const answer = await cluster.played(`${PACKS_URL}/${path}`, { headers: LOGIN });
    const list = (await answer.json()) as SlurmHosts;
    for (const node of list.hosts) {
      const reason = rebooting.get(node.host);
      if (reason !== undefined) Object.assign(node, { slurm_state: 'reboot^' });
      if (typeof reason === 'string') Object.assign(node, { reason });
    }
    return Response.json(list);
  };
});
afterEach(() => cluster.close());

const said = async () =>
  (await cluster.entries()).map(({ action, hosts, text }) => [action, fold(hosts), text]);
const out = () => ({
  drained: NODES.filter((name) => host(cluster.world, name).slurm!.drain),
  inMaintenance: NODES.filter((name) => host(cluster.world, name).sup.maintenance !== null),
});

describe('a node of a plan that reboots', () => {
  it('is still drained at the start: it goes in maintenance with the others', async () => {
    const id = await cluster.plan(NODES);
    await cluster.run(4 * MINUTE);
    rebooting.set('c001', null);
    await cluster.run(2 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'running', maintained: NODES });
    expect((await said()).at(-1)).toEqual(['Start maintenance', 'c[001-004]', SIGNED]);
  });

  it.each(['maintenance', 'drain'] as const)(
    'is resumed at the end of a plan of kind %s',
    async (kind) => {
      const id = await cluster.plan(NODES, { ...SHORT, kind });
      await cluster.run(9 * MINUTE);
      rebooting.set('c001', null);
      await cluster.run(3 * MINUTE);
      expect(await cluster.row(id)).toMatchObject({ state: 'ended', held: [] });
      expect(out()).toEqual({ drained: [], inMaintenance: [] });
      expect(await said()).toContainEqual(['Resume', 'c[001-004]', SIGNED]);
    }
  );

  it('is drained by the plan when it has another reason', async () => {
    const id = await cluster.plan(NODES);
    rebooting.set('c001', 'Reboot ASAP');
    await cluster.run(3 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ drained: NODES, failed: [] });
    expect(await said()).toEqual([['drained', 'c[001-004]', SIGNED]]);
  });

  it('is left as it was when somebody gave it another reason after the drain', async () => {
    const id = await cluster.plan(NODES);
    await cluster.run(4 * MINUTE);
    rebooting.set('c001', 'New kernel');
    await cluster.run(2 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ maintained: ['c002', 'c003', 'c004'] });
    expect((await said()).at(-1)).toEqual([
      'Start maintenance',
      'c[001-004]',
      `${SIGNED}. Already rebooting, left as it was: c001.`,
    ]);
  });

  it('comes back too when somebody had resumed it, and Slurm kept the reason of the plan', async () => {
    const id = await cluster.plan(NODES, SHORT);
    await cluster.run(3 * MINUTE);
    resume(cluster.world, ['c001'], 'jdoe');
    await cluster.run(MINUTE);
    rebooting.set('c001', `[bbui] ${SIGNED}`);
    await cluster.run(2 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ maintained: NODES });
    rebooting.clear();
    await cluster.run(6 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'ended', held: [] });
    expect(out()).toEqual({ drained: [], inMaintenance: [] });
  });
});
