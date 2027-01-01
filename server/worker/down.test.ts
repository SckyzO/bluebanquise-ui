import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fold } from '../../src/data/nodeset';
import { drain, resume } from '../../src/sim/slurm-actions';
import { host } from '../../src/sim/world';
import { CLUSTER_NOW, MINUTE, startCluster, type Cluster } from '../testing/cluster';

const NODES = ['c001', 'c002', 'c003', 'c004'];
const OTHERS = ['c002', 'c003', 'c004'];
const SHORT = { endsAt: CLUSTER_NOW + 10 * MINUTE };
const SIGNED = 'PDU swap (plan p-1, alice)';
const REASON = '[jdoe] DIMM';

let cluster: Cluster;
beforeEach(async () => {
  cluster = await startCluster();
});
afterEach(() => cluster.close());

/** `scontrol update State=DOWN`, by a person. */
const setDown = (names: string[]) => {
  for (const name of names) {
    Object.assign(host(cluster.world, name).slurm!, { down: true, reason: REASON });
  }
};
const slurmOf = (name: string) => host(cluster.world, name).slurm!;
const said = async () =>
  (await cluster.entries()).map(({ action, hosts, text }) => [action, fold(hosts), text]);
const asked = () =>
  cluster.site.calls
    .filter(({ method, path }) => method === 'POST' && path.startsWith('slurm/'))
    .map(({ path, body }) => [path, (body as { hosts: string }).hosts]);

describe('a node that somebody set down in Slurm', () => {
  it.each(['maintenance', 'drain'] as const)(
    'is left alone by a plan of kind %s, from the drain to the end',
    async (kind) => {
      setDown(['c001']);
      const id = await cluster.plan(NODES, { ...SHORT, kind });
      await cluster.run(12 * MINUTE);
      const maintained = kind === 'maintenance' ? OTHERS : [];
      expect(await cluster.row(id)).toMatchObject({
        state: 'ended',
        drained: OTHERS,
        maintained,
        held: [],
        failed: [],
      });
      expect(slurmOf('c001')).toMatchObject({ down: true, drain: false, reason: REASON });
      expect(host(cluster.world, 'c001').sup.maintenance).toBeNull();
      expect(asked()).toEqual([
        ['slurm/api/drain', 'c[002-004]'],
        ['slurm/api/resume', 'c[002-004]'],
      ]);
      const text = `${SIGNED}. Already down, left as it was: c001.`;
      const isMaintenance = kind === 'maintenance';
      expect(await said()).toEqual([
        ['drained', 'c[001-004]', text],
        ...(isMaintenance ? [['Start maintenance', 'c[001-004]', text]] : []),
        ...(isMaintenance ? [['End maintenance', 'c[002-004]', SIGNED]] : []),
        ['Resume', 'c[002-004]', SIGNED],
        ['ended', 'c[001-004]', SIGNED],
      ]);
    }
  );

  it.each([
    ['down', setDown],
    ['drained', (names: string[]) => void drain(cluster.world, names, 'DIMM', 'jdoe')],
  ])('all of them %s: the plan takes none, and ends', async (why, act) => {
    act(NODES);
    const id = await cluster.plan(NODES, SHORT);
    await cluster.run(12 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({
      state: 'ended',
      drained: [],
      maintained: [],
      held: [],
      failed: [],
    });
    expect(cluster.writes()).toEqual([]);
    expect(await said()).toEqual([
      ['drained', 'c[001-004]', `${SIGNED}. Already ${why}, left as they were: c[001-004].`],
      ['ended', 'c[001-004]', SIGNED],
    ]);
  });

  it('goes in maintenance with no drain when it was put back before the start', async () => {
    setDown(['c001']);
    const id = await cluster.plan(NODES, SHORT);
    await cluster.run(3 * MINUTE);
    resume(cluster.world, ['c001'], 'jdoe');
    await cluster.run(3 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ drained: OTHERS, maintained: NODES });
    expect((await said()).at(-1)).toEqual(['Start maintenance', 'c[001-004]', SIGNED]);
  });

  it('is theirs when the plan had drained it', async () => {
    const id = await cluster.plan(NODES, SHORT);
    await cluster.run(3 * MINUTE);
    resume(cluster.world, ['c001'], 'jdoe');
    await cluster.run(MINUTE);
    setDown(['c001']);
    await cluster.run(2 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ drained: NODES, maintained: OTHERS });
    expect((await said()).at(-1)![2]).toBe(`${SIGNED}. Already down, left as it was: c001.`);
    await cluster.run(6 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'ended', held: [] });
    expect(slurmOf('c001')).toMatchObject({ down: true, reason: REASON });
    expect(asked().at(-1)).toEqual(['slurm/api/resume', 'c[002-004]']);
  });

  it('is not resumed at the end when the plan had put it in maintenance', async () => {
    const id = await cluster.plan(NODES, SHORT);
    await cluster.run(6 * MINUTE);
    resume(cluster.world, ['c001'], 'jdoe');
    await cluster.run(MINUTE);
    setDown(['c001']);
    await cluster.run(5 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'ended', maintained: NODES, held: [] });
    expect(slurmOf('c001')).toMatchObject({ down: true, reason: REASON });
    expect(asked().at(-1)).toEqual(['slurm/api/resume', 'c[002-004]']);
  });
});

describe('a node that is down as it does not answer', () => {
  it.each([
    ['down*', 'Not responding'],
    ['down*', ''],
    ['idle*', REASON],
  ])('is drained: %s, with the reason %j', async (slurm_state, reason) => {
    cluster.site.slurmSays.set('c001', { slurm_state, reason });
    const id = await cluster.plan(NODES);
    // Its state is read again once it is drained.
    cluster.site.intercept = ({ path }) => {
      if (path === 'slurm/api/drain') cluster.site.slurmSays.clear();
    };
    await cluster.run(3 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ drained: NODES, failed: [] });
    expect(await said()).toEqual([['drained', 'c[001-004]', SIGNED]]);
  });

  it('is not said to be back in service when somebody resumed it before the start', async () => {
    const id = await cluster.plan(NODES);
    await cluster.run(3 * MINUTE);
    cluster.site.slurmSays.set('c001', { slurm_state: 'down*', reason: 'Not responding' });
    await cluster.run(3 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ maintained: OTHERS });
    expect((await said()).at(-1)).toEqual([
      'Start maintenance',
      'c[001-004]',
      `${SIGNED}. Already resumed, left as it was: c001.`,
    ]);
  });
});

describe('a node that Slurm refuses, as it has less memory than its configuration', () => {
  // It keeps the drain, and writes its own reason over the one of the plan.
  const LOW = 'Low RealMemory (reported:64000 < 100.00% of configured:128000)';
  const REFUSED = { slurm_state: 'inval', reason: LOW };

  it.each([
    ['before the start', 3],
    ['in the maintenance', 6],
  ])('is held when the plan had drained it: %s', async (_, minutes) => {
    const id = await cluster.plan(NODES, SHORT);
    await cluster.run(minutes * MINUTE);
    cluster.site.slurmSays.set('c001', REFUSED);
    await cluster.run((13 - minutes) * MINUTE);
    expect(await cluster.row(id)).toMatchObject({
      state: 'held',
      maintained: NODES,
      held: ['c001'],
    });
    expect(asked().at(-1)).toEqual(['slurm/api/resume', 'c[002-004]']);
    expect((await said()).at(-1)).toEqual([
      'held',
      'c001',
      `${SIGNED}. Failed on c001: Slurm refuses it.`,
    ]);
  });

  // It registers well: Slurm still drains it, with the same reason.
  it.each([
    ['before the start', 3, LOW],
    ['in the maintenance', 6, LOW],
    ['in the maintenance', 6, 'Could not unpack gres data, Low CPUs'],
    ['in the maintenance', 6, 'RestrictedCoresPerGPU=4 but no gpus on node c001'],
    // Some versions refuse it with no text, and clear the reason of the plan.
    ['before the start', 3, ''],
    ['in the maintenance', 6, ''],
  ])(
    'is held though it is corrected since: %s (minute %i), with the reason %j',
    async (_, minutes, reason) => {
      const id = await cluster.plan(NODES, SHORT);
      await cluster.run(minutes * MINUTE);
      cluster.site.slurmSays.set('c001', { slurm_state: 'inval', reason });
      await cluster.run(MINUTE);
      cluster.site.slurmSays.set('c001', { slurm_state: 'drained', reason });
      await cluster.run((12 - minutes) * MINUTE);
      expect(await cluster.row(id)).toMatchObject({
        state: 'held',
        maintained: NODES,
        held: ['c001'],
      });
      const start = (await said()).find(([action]) => action === 'Start maintenance');
      expect(start).toEqual(['Start maintenance', 'c[001-004]', SIGNED]);
    }
  );

  it('is held by a plan that only drains', async () => {
    const id = await cluster.plan(NODES, { ...SHORT, kind: 'drain' });
    await cluster.run(3 * MINUTE);
    cluster.site.slurmSays.set('c001', REFUSED);
    await cluster.run(10 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'held', held: ['c001'] });
  });

  it.each([
    ['inval', LOW],
    ['inval', ''],
    ['inval*', `${LOW} : Not responding`],
  ])('is left alone when it was so before the drain: %s, %j', async (slurm_state, reason) => {
    cluster.site.slurmSays.set('c001', { slurm_state, reason });
    const id = await cluster.plan(NODES, SHORT);
    await cluster.run(12 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'ended', drained: OTHERS, held: [] });
    expect((await said())[0][2]).toBe(`${SIGNED}. Already down, left as it was: c001.`);
  });
});
