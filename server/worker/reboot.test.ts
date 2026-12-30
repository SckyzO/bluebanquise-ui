import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fold } from '../../src/data/nodeset';
import { resume } from '../../src/sim/slurm-actions';
import { host } from '../../src/sim/world';
import { CLUSTER_NOW, MINUTE, startCluster, type Cluster } from '../testing/cluster';

const NODES = ['c001', 'c002', 'c003', 'c004'];
const SHORT = { endsAt: CLUSTER_NOW + 10 * MINUTE };
const SIGNED = 'PDU swap (plan p-1, alice)';

let cluster: Cluster;
beforeEach(async () => {
  cluster = await startCluster();
  // Slurm forgets the reboot of a node that it resumes.
  cluster.site.intercept = ({ path }) => {
    if (path === 'slurm/api/resume') cluster.site.slurmSays.clear();
  };
});
afterEach(() => cluster.close());

const said = async () =>
  (await cluster.entries()).map(({ action, hosts, text }) => [action, fold(hosts), text]);
/** From now on c001 reboots, with its own reason unless another is given. */
const reboots = (reason?: string) =>
  void cluster.site.slurmSays.set('c001', {
    slurm_state: 'reboot^',
    ...(reason !== undefined && { reason }),
  });
const out = () => ({
  drained: NODES.filter((name) => host(cluster.world, name).slurm!.drain),
  inMaintenance: NODES.filter((name) => host(cluster.world, name).sup.maintenance !== null),
});

describe('a node of a plan that reboots', () => {
  it('is still drained at the start: it goes in maintenance with the others', async () => {
    const id = await cluster.plan(NODES);
    await cluster.run(4 * MINUTE);
    reboots();
    await cluster.run(2 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'running', maintained: NODES });
    expect((await said()).at(-1)).toEqual(['Start maintenance', 'c[001-004]', SIGNED]);
  });

  it.each(['maintenance', 'drain'] as const)(
    'is resumed at the end of a plan of kind %s',
    async (kind) => {
      const id = await cluster.plan(NODES, { ...SHORT, kind });
      await cluster.run(9 * MINUTE);
      reboots();
      await cluster.run(3 * MINUTE);
      expect(await cluster.row(id)).toMatchObject({ state: 'ended', held: [] });
      expect(out()).toEqual({ drained: [], inMaintenance: [] });
      expect(await said()).toContainEqual(['Resume', 'c[001-004]', SIGNED]);
    }
  );

  it('is drained by the plan when it has another reason', async () => {
    const id = await cluster.plan(NODES);
    reboots('Reboot ASAP');
    await cluster.run(3 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ drained: NODES, failed: [] });
    expect(await said()).toEqual([['drained', 'c[001-004]', SIGNED]]);
  });

  it('is left as it was when somebody gave it another reason after the drain', async () => {
    const id = await cluster.plan(NODES);
    await cluster.run(4 * MINUTE);
    reboots('New kernel');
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
    reboots(`[bbui] ${SIGNED}`);
    await cluster.run(2 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ maintained: NODES });
    cluster.site.slurmSays.clear();
    await cluster.run(6 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'ended', held: [] });
    expect(out()).toEqual({ drained: [], inMaintenance: [] });
  });
});
