import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { expand, fold } from '../../src/data/nodeset';
import type { PlanInput } from '../../src/data/plans';
import { cancelPlan, createPlan, endPlan, missPlan, planWorker } from '../../src/sim/planner';
import { drain, resume } from '../../src/sim/slurm-actions';
import { maintStart, maintStop, probe } from '../../src/sim/supervision';
import { advance, host, pushEvent, stopPrometheus, tick, type World } from '../../src/sim/world';
import { signed } from '../../src/store/plans';
import {
  CLUSTER_NOW,
  MINUTE,
  planInput,
  quietWorld,
  startCluster,
  type Cluster,
} from '../testing/cluster';
import { createLease } from './lease';

const SECOND = 1000;
const DAY = 24 * 60 * MINUTE;
const NODES = ['c001', 'c002', 'c003', 'c004'];
/** c017 and c145 have a check that fails, in this world. */
const nodes = (from: number, count: number) =>
  Array.from({ length: count }, (_, i) => `c${String(from + i).padStart(3, '0')}`);
/** Ends 10 minutes after it was made: drained at 1, in maintenance at 5. */
const SHORT = { endsAt: CLUSTER_NOW + 10 * MINUTE };
const FAULT = { ssh_check_dmesg_errors: 'EXT4-fs error (device nvme0n1p3)' };

const RESUME = 'POST slurm/api/resume';
const hostOf = (name: string) => `supervision/api/hosts/${name}`;
const PROBE = /^POST supervision\/api\/hosts\/[^/]+\/probe$/;
const STOP = /^DELETE supervision\/api\/hosts\/[^/]+\/maintenance$/;

const noAnswer = (): never => {
  throw new TypeError('fetch failed', { cause: { code: 'ECONNRESET' } });
};

let cluster: Cluster;
beforeEach(async () => {
  cluster = await startCluster();
});
afterEach(() => cluster.close());

const sent = (what: RegExp | string) =>
  cluster.writes().filter((call) => (typeof what === 'string' ? call === what : what.test(call)))
    .length;
/** The nodes that are drained, and those in maintenance. */
const outIn = (world: World, names: readonly string[]) => ({
  drained: names.filter((name) => host(world, name).slurm?.drain),
  inMaintenance: names.filter((name) => host(world, name).sup.maintenance !== null),
});
const out = (names: readonly string[]) => outIn(cluster.world, names);
const NOBODY = { drained: [], inMaintenance: [] };
/** What bbui has written since the start of the maintenance: the action, the nodes, the text. */
const back = async () =>
  (await cluster.entries())
    .filter(
      ({ by, action }) => by === 'bbui' && !['drained', 'Start maintenance'].includes(action ?? '')
    )
    .map(({ action, hosts, text }) => [action, fold(hosts), text]);
const SIGNED = 'PDU swap (plan p-1, alice)';

/** A cancel, as the API writes it for a plan that has drained, or has a step under way. */
const cancel = (id: string) => {
  const { at } = cluster.site;
  const changes = { cancelledAt: at, returning: true, returningAt: at };
  return cluster.change(id, { state: 'cancelled', ...changes });
};

/** Answers for the probe of `name` with a job that says `said`. */
function probeJob(name: string, said: () => { ended: number | null }) {
  let started = 0;
  cluster.site.intercept = ({ method, path }) => {
    if (method === 'POST' && path === `${hostOf(name)}/probe`) {
      started = cluster.site.at / 1000;
      return Response.json({ job: 'x1' }, { status: 202 });
    }
    if (path !== 'supervision/api/jobs/x1') return;
    return Response.json({ job: 'x1', host: name, state: 'failed', started, ...said() });
  };
}

describe('the return of a plan, as the simulator plays it', () => {
  type Act = (world: World) => void;
  type Way = 'end' | 'end now' | 'cancel' | 'cancel once missed' | 'end once missed';
  /**
   * The same plan, with the same hands on its nodes, in the cluster and in the simulator. What each
   * leaves: the entries of bbui, the plan, and its nodes.
   */
  async function both(
    hosts: string[],
    input: Partial<PlanInput>,
    way: Way,
    { before = () => {}, during = () => {} }: { before?: Act; during?: Act }
  ) {
    const wayAt = way === 'cancel' ? 3 * MINUTE : 8 * MINUTE;
    const keep = ({
      hosts,
      action,
      text,
      by,
      plan,
      outSince,
    }: World['bbui']['entries'][number]) => ({
      hosts,
      action,
      text,
      by,
      plan,
      outSince: outSince ?? null,
    });

    before(cluster.world);
    const id = await cluster.plan(hosts, { ...SHORT, ...input });
    await cluster.run(2 * MINUTE);
    if (way.endsWith('missed')) await cluster.change(id, { state: 'waiting' });
    await cluster.run(wayAt - 3 * MINUTE + 30 * SECOND);
    during(cluster.world);
    await cluster.run(30 * SECOND);
    if (way.startsWith('cancel')) await cancel(id);
    if (way === 'end now') {
      const { at } = cluster.site;
      await cluster.change(id, { endsAt: at, returning: true });
    }
    await cluster.run(12 * MINUTE);

    const world = quietWorld();
    const to = (at: number) => {
      while (world.now < CLUSTER_NOW + at) tick(world, world.now + SECOND, [planWorker]);
    };
    before(world);
    const plan = createPlan(world, planInput(CLUSTER_NOW, hosts, { ...SHORT, ...input }), 'alice');
    to(2 * MINUTE);
    if (way.endsWith('missed')) missPlan(world, plan.id);
    to(wayAt - MINUTE + 30 * SECOND);
    during(world);
    to(wayAt);
    if (way.startsWith('cancel')) cancelPlan(world, plan.id, 'Vendor late', 'mlefevre');
    if (way === 'end now') endPlan(world, plan.id, 'Done early', 'jdoe');
    to(wayAt + 12 * MINUTE);

    const ofPlan = ({ state, held, drained, maintained, failed, returning }: typeof plan) => ({
      state,
      held,
      drained,
      maintained,
      failed,
      returning,
    });
    const row = await cluster.row(id);
    expect(row).toMatchObject({ step: null, work: new Map() });
    return {
      server: {
        entries: (await cluster.entries()).filter(({ by }) => by === 'bbui').map(keep),
        plan: ofPlan({ ...plan, ...row }),
        nodes: outIn(cluster.world, hosts),
      },
      simulator: {
        entries: world.bbui.entries
          // The row of the cluster was put in waiting by hand, with no entry.
          .filter(({ by, text }) => by === 'bbui' && !text.startsWith('Not started: '))
          .reverse()
          .map(keep),
        plan: ofPlan(plan),
        nodes: outIn(world, hosts),
      },
    };
  }

  const drainedAgain = (name: string) => (world: World) => {
    const reason = 'supervision: ssh_check_dmesg_errors';
    Object.assign(host(world, name).slurm!, { drain: true, reason });
  };

  it.each<[string, Way, string, string[], Partial<PlanInput>, { before?: Act; during?: Act }]>([
    ['its end comes', 'end', 'ended', NODES, {}, {}],
    ['End now', 'end now', 'ended', NODES, {}, {}],
    ['a cancel after its drain', 'cancel', 'cancelled', NODES, {}, {}],
    ['a cancel once its start was missed', 'cancel once missed', 'cancelled', NODES, {}, {}],
    ['an end that comes before its start', 'end once missed', 'cancelled', NODES, {}, {}],
    ['a Drain only plan', 'end', 'ended', NODES, { kind: 'drain' }, {}],
    ['nodes that are not of Slurm', 'end', 'ended', ['mg1', 'io01', 'c001'], {}, {}],
    [
      'a node that fails its probe',
      'end',
      'held',
      NODES,
      {},
      { during: (world) => void (host(world, 'c002').faults = FAULT) },
    ],
    [
      'a node with a latched error',
      'end now',
      'held',
      NODES,
      {},
      { during: (world) => void (host(world, 'c003').sup.latched = true) },
    ],
    [
      'nodes that others held before',
      'end',
      'ended',
      NODES,
      {},
      {
        before: (world) => {
          drain(world, ['c003'], 'DIMM', 'jdoe');
          maintStart(world, ['c004'], 'Fan', 'jdoe');
        },
      },
    ],
    [
      'nodes that a person brought back, or still holds',
      'end',
      'ended',
      nodes(1, 6),
      {},
      {
        during: (world) => {
          // Back for good, out of maintenance alone, in one of jdoe, and drained again by jdoe.
          maintStop(world, ['c001', 'c002', 'c003', 'c004'], 'Mine', 'jdoe');
          maintStart(world, ['c003'], 'Mine', 'jdoe');
          resume(world, ['c001', 'c004'], 'jdoe');
          advance(world, world.now + SECOND);
          drain(world, ['c004'], 'DIMM', 'jdoe');
        },
      },
    ],
    [
      'a node that Supervision drained again',
      'end',
      'held',
      NODES,
      { kind: 'drain' },
      { during: drainedAgain('c004') },
    ],
    ['the same, on a cancel', 'cancel', 'cancelled', NODES, {}, { during: drainedAgain('c004') }],
    [
      'a node that Slurm lost, and one that rebooted',
      'end',
      'ended',
      NODES,
      {},
      {
        during: (world) => {
          host(world, 'c001').slurm!.reason += ' : Not responding';
          host(world, 'c002').slurm!.reason += ' : Not responding : reboot complete';
        },
      },
    ],
  ])('%s', async (_, way, state, hosts, input, acts) => {
    const { server, simulator } = await both(hosts, input, way, acts);
    expect(server).toEqual(simulator);
    expect(server.plan).toMatchObject({ state, returning: false });
    expect(server.entries.length).toBeGreaterThan(1);
  });

  it.each<[string, string, Way, Partial<PlanInput>, Act]>([
    [
      'c002: its checks did not pass',
      'a check that fails',
      'end',
      {},
      (world) => void (host(world, 'c002').faults = FAULT),
    ],
    [
      'c003: its checks did not pass',
      'a latched error',
      'end now',
      {},
      (world) => void (host(world, 'c003').sup.latched = true),
    ],
    [
      'c004: Supervision has drained it again',
      'another drain',
      'end',
      { kind: 'drain' },
      drainedAgain('c004'),
    ],
    [
      'c004: Supervision has drained it again',
      'another drain, on a cancel',
      'cancel',
      {},
      drainedAgain('c004'),
    ],
  ])('says why a node stays out, %s (%s)', async (why, _, way, input, during) => {
    const { server, simulator } = await both(NODES, input, way, { during });
    expect(server).toEqual(simulator);
    const { action, text } = server.entries.find((entry) => entry.action === 'held')!;
    expect([action, text]).toEqual(['held', `${SIGNED}. Failed on ${why}.`]);
  });

  it('gives two reasons in the order of the nodes in the plan', async () => {
    const { server, simulator } = await both(NODES, {}, 'end', {
      during: (world) => {
        maintStop(world, ['c001'], 'Mine', 'jdoe');
        drainedAgain('c001')(world);
        host(world, 'c003').faults = FAULT;
      },
    });
    expect(server).toEqual(simulator);
    expect(server.entries.at(-1)!.text).toBe(
      `${SIGNED}. Failed on c001: Supervision has drained it again. Failed on c003: its checks did not pass.`
    );
  });
});

describe('the steps of a return', () => {
  it('probes, ends the maintenance, then resumes, each once, and frees nobody twice', async () => {
    const id = await cluster.plan(NODES, SHORT);
    await cluster.run(9 * MINUTE + 50 * SECOND);
    cluster.site.audits.length = 0;
    await cluster.run(10 * SECOND);
    expect(await cluster.row(id)).toMatchObject({
      state: 'running',
      returning: true,
      returningAt: CLUSTER_NOW + 10 * MINUTE,
      step: { name: 'probe', at: CLUSTER_NOW + 10 * MINUTE },
    });
    await cluster.run(10 * SECOND);
    expect(await cluster.row(id)).toMatchObject({ step: { name: 'resume' } });
    expect(out(NODES).inMaintenance).toEqual([]);
    await cluster.run(MINUTE);
    expect(out(NODES)).toEqual(NOBODY);
    expect(await cluster.row(id)).toMatchObject({
      state: 'ended',
      returning: false,
      returningAt: CLUSTER_NOW + 10 * MINUTE,
      step: null,
      held: [],
      work: new Map(),
    });
    expect([sent(PROBE), sent(STOP), sent(RESUME)]).toEqual([4, 4, 1]);
    expect(await back()).toEqual([
      ['End maintenance', 'c[001-004]', SIGNED],
      ['Resume', 'c[001-004]', SIGNED],
      ['ended', 'c[001-004]', SIGNED],
    ]);
    expect(cluster.site.audits.map((line) => /action="([^"]+)"/.exec(line)![1])).toEqual([
      'plan.probe',
      'plan.maintenance.stop',
      'plan.resume',
    ]);
    expect(cluster.site.audits.at(-1)).toContain('message="p-1, ended"');
    await cluster.run(5 * MINUTE);
    expect(await back()).toHaveLength(3);
  });

  it('says how late the end ran, when that is more than two ticks', async () => {
    const id = await cluster.plan(NODES, SHORT);
    await cluster.run(9 * MINUTE);
    cluster.site.at += 75 * MINUTE;
    await cluster.restart();
    await cluster.run(2 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'ended' });
    expect((await back()).at(-1)).toEqual([
      'ended',
      'c[001-004]',
      `${SIGNED}. The end ran 74 minutes late.`,
    ]);
  });

  it('says it too after reasons that are cut', async () => {
    const all = nodes(1, 6);
    const id = await cluster.plan(all, SHORT);
    await cluster.run(9 * MINUTE);
    cluster.site.at += 75 * MINUTE;
    await cluster.restart();
    cluster.site.intercept = ({ method, path }) => {
      if (!PROBE.test(`${method} ${path}`)) return;
      const error = `fault ${/c00(\d)/.exec(path)![1]}: ${'x'.repeat(5000)}`;
      return Response.json({ error }, { status: 400 });
    };
    await cluster.run(2 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'held', held: all });
    const [action, , text] = (await back()).at(-1)!;
    expect(action).toBe('held');
    expect(text).toMatch(/x… The end ran 74 minutes late\.$/);
    expect(text!.length).toBeLessThanOrEqual(1000);
    for (const number of [1, 2, 3, 4]) expect(text).toContain(`Failed on c00${number}: fault`);
  });

  it.each([
    [10, ''],
    [40, '. The end ran 40 seconds late.'],
  ])('an end %s s late', async (seconds, said) => {
    const endsAt = SHORT.endsAt - seconds * SECOND;
    await cluster.plan(NODES, { endsAt });
    await cluster.run(9 * MINUTE);
    cluster.site.at = SHORT.endsAt - 10 * SECOND;
    await cluster.run(MINUTE);
    expect((await back()).at(-1)![2]).toBe(SIGNED + said);
  });

  it.each<['supervision' | 'slurm', Partial<PlanInput>]>([
    ['supervision', {}],
    ['slurm', {}],
    ['slurm', { kind: 'drain' }],
  ])(
    'an end that waits for %s is late, with %j, and a restart forgets nothing',
    async (pack, input) => {
      const id = await cluster.plan(NODES, { ...SHORT, ...input });
      await cluster.run(9 * MINUTE);
      const speak = cluster.played.silence(pack);
      await cluster.run(11 * MINUTE);
      expect(await cluster.row(id)).toMatchObject({ state: 'running', returning: true });
      await cluster.restart();
      await cluster.run(9 * MINUTE + 50 * SECOND);
      speak();
      await cluster.run(20 * SECOND);
      await cluster.restart();
      await cluster.run(3 * MINUTE);
      expect(await cluster.row(id)).toMatchObject({ state: 'ended' });
      expect((await back()).at(-1)![2]).toBe(`${SIGNED}. The end ran 20 minutes late.`);
    }
  );

  it('an end that began in time is not late, however long a probe and a pack then take', async () => {
    const id = await cluster.plan(NODES, SHORT);
    await cluster.run(9 * MINUTE);
    probeJob('c002', () => {
      const isOver = cluster.site.at >= SHORT.endsAt + 5 * MINUTE;
      return { ended: isOver ? cluster.site.at / 1000 : null };
    });
    await cluster.run(2 * MINUTE);
    const speak = cluster.played.silence('supervision');
    await cluster.run(10 * MINUTE);
    await cluster.restart();
    speak();
    cluster.site.intercept = () => {};
    await cluster.run(3 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'ended', returningAt: SHORT.endsAt });
    expect((await back()).at(-1)![2]).toBe(SIGNED);
  });

  it('nor is it when its nodes are probed again, after a long wait for their end of maintenance', async () => {
    const id = await cluster.plan(NODES, SHORT);
    cluster.site.intercept = ({ method }) => (method === 'DELETE' ? noAnswer() : undefined);
    await cluster.run(12 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ step: { name: 'stop' } });
    const speak = cluster.played.silence('supervision');
    await cluster.run(20 * MINUTE);
    speak();
    cluster.site.intercept = ({ method }) => (method === 'POST' ? noAnswer() : undefined);
    await cluster.run(3 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ step: { name: 'probe' } });
    cluster.site.intercept = () => {};
    await cluster.run(4 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'ended', returningAt: SHORT.endsAt });
    expect((await back()).at(-1)![2]).toBe(SIGNED);
  });

  it.each(['supervision', 'slurm'] as const)(
    'nor is it when %s goes silent as the resume ends',
    async (pack) => {
      const id = await cluster.plan(NODES, SHORT);
      await cluster.run(10 * MINUTE + 10 * SECOND);
      expect(await cluster.row(id)).toMatchObject({ step: { name: 'resume' } });
      let speak = () => {};
      cluster.site.answered = ({ path, method }) => {
        const isOver = cluster.world.actions.some(
          ({ action, state }) => action === 'resume' && state !== 'running'
        );
        if (method !== 'GET' || !path.startsWith('slurm/api/jobs/') || !isOver) return;
        speak = cluster.played.silence(pack);
        cluster.site.answered = () => {};
      };
      await cluster.run(MINUTE);
      expect(await cluster.row(id)).toMatchObject({ returning: true, drained: NODES });
      await cluster.run(60 * MINUTE);
      speak();
      await cluster.run(5 * MINUTE);
      expect(await cluster.row(id)).toMatchObject({ state: 'ended', returningAt: SHORT.endsAt });
      expect((await back()).at(-1)![2]).toBe(SIGNED);
    }
  );

  it('nor is it when the probes are asked for again after a restart, with no answer', async () => {
    const id = await cluster.plan(NODES, SHORT);
    await cluster.run(10 * MINUTE);
    await cluster.restart();
    cluster.site.intercept = ({ method }) => (method === 'POST' ? noAnswer() : undefined);
    await cluster.run(30 * MINUTE);
    cluster.site.intercept = () => {};
    await cluster.run(5 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'ended', returningAt: SHORT.endsAt });
    expect((await back()).at(-1)![2]).toBe(SIGNED);
  });

  it('nor is it when a node that passed is probed again for the others', async () => {
    const id = await cluster.plan(['c001', 'c002'], SHORT);
    cluster.site.intercept = ({ method, path }) =>
      method === 'POST' && path === `${hostOf('c002')}/probe` ? noAnswer() : undefined;
    await cluster.run(20 * MINUTE);
    cluster.site.intercept = ({ method }) => (method === 'POST' ? noAnswer() : undefined);
    await cluster.run(10 * MINUTE);
    cluster.site.intercept = () => {};
    await cluster.run(5 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ returning: false, returningAt: SHORT.endsAt });
    expect((await back()).at(-1)![2]).not.toContain('late');
  });

  it('an end that waits is late too when nothing is left to bring back', async () => {
    const id = await cluster.plan(NODES, { ...SHORT, kind: 'drain' });
    await cluster.run(9 * MINUTE);
    resume(cluster.world, NODES, 'jdoe');
    const speak = cluster.played.silence('slurm');
    await cluster.run(20 * MINUTE + 50 * SECOND);
    speak();
    await cluster.run(MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'ended' });
    expect((await back()).at(-1)![2]).toBe(`${SIGNED}. The end ran 20 minutes late.`);
  });

  it('a write that fails as the packs answer does not lose how late the end is', async () => {
    const id = await cluster.plan(NODES, SHORT);
    await cluster.run(9 * MINUTE);
    const speak = cluster.played.silence('supervision');
    await cluster.run(20 * MINUTE + 50 * SECOND);
    speak();
    cluster.site.breaking.add(id);
    await cluster.run(10 * SECOND);
    cluster.site.breaking.clear();
    await cluster.restart();
    await cluster.run(3 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'ended' });
    expect((await back()).at(-1)![2]).toMatch(/\. The end ran 2\d minutes late\.$/);
  });

  it('a plan with nothing out ends at once, and asks nothing of the packs', async () => {
    maintStart(cluster.world, NODES, 'Rack PDU', 'jdoe');
    const id = await cluster.plan(NODES, SHORT);
    await cluster.run(10 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'ended', maintained: [], held: [] });
    expect(cluster.writes()).toEqual([]);
    expect(out(NODES).inMaintenance).toEqual(NODES);
  });
});

describe('the probe of a return', () => {
  it('a pass older than it proves nothing: the node is held', async () => {
    const id = await cluster.plan(NODES, SHORT);
    // Every probe passes, long before.
    await cluster.run(9 * MINUTE);
    probeJob('c002', () => ({ ended: cluster.site.at / 1000 }));
    await cluster.run(2 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({
      state: 'held',
      held: ['c002'],
      failed: ['c002'],
    });
    expect(out(NODES)).toEqual({ drained: ['c002'], inMaintenance: ['c002'] });
    expect((await back()).at(-1)).toEqual([
      'held',
      'c002',
      `${SIGNED}. Failed on c002: its probe ended with no result.`,
    ]);
  });

  it('a Probe now of a person after it counts', async () => {
    const id = await cluster.plan(NODES, SHORT);
    await cluster.run(10 * MINUTE - 5 * SECOND);
    probeJob('c002', () => {
      const isOver = cluster.site.at >= SHORT.endsAt + 25 * SECOND;
      return { ended: isOver ? cluster.site.at / 1000 : null };
    });
    await cluster.run(10 * SECOND);
    probe(cluster.world, ['c002'], 'jdoe');
    await cluster.run(2 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'ended', held: [] });
    expect(out(NODES)).toEqual(NOBODY);
  });

  it('one that has not ended after 15 minutes failed', async () => {
    const id = await cluster.plan(NODES, SHORT);
    await cluster.run(9 * MINUTE);
    probeJob('c002', () => ({ ended: null }));
    await cluster.run(16 * MINUTE - 10 * SECOND);
    expect(await cluster.row(id)).toMatchObject({ step: { name: 'probe' }, failed: [] });
    await cluster.run(MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'held', held: ['c002'] });
    expect((await back()).at(-1)![2]).toBe(
      `${SIGNED}. Failed on c002: its probe did not end in 15 minutes.`
    );
    // The other passes are 15 minutes old by then: made again.
    expect(out(NODES)).toEqual({ drained: ['c002'], inMaintenance: ['c002'] });
  });

  it('one that Supervision refuses failed, with what it says', async () => {
    const id = await cluster.plan(NODES, SHORT);
    cluster.site.intercept = ({ path }) =>
      path === `${hostOf('c002')}/probe`
        ? Response.json({ error: 'c002 is not a supervised host' }, { status: 404 })
        : undefined;
    await cluster.run(12 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'held', held: ['c002'] });
    expect((await back()).at(-1)![2]).toBe(
      `${SIGNED}. Failed on c002: the node is not a supervised host.`
    );
  });

  it('one with no answer is asked again', async () => {
    const id = await cluster.plan(NODES, SHORT);
    cluster.played.loseAnswer(`${hostOf('c002')}/probe`);
    await cluster.run(12 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'ended', held: [] });
    expect(sent(PROBE)).toBe(5);
  });

  it('a pass that ended more than 15 minutes ago is made again', async () => {
    const id = await cluster.plan(NODES, SHORT);
    await cluster.run(10 * MINUTE);
    expect(sent(PROBE)).toBe(4);
    const speak = cluster.played.silence('supervision');
    await cluster.run(20 * MINUTE);
    host(cluster.world, 'c003').faults = FAULT;
    speak();
    await cluster.run(2 * MINUTE);
    expect(sent(PROBE)).toBe(8);
    expect(await cluster.row(id)).toMatchObject({ state: 'held', held: ['c003'] });
  });

  it('so is one that waited for the end of the maintenance', async () => {
    const id = await cluster.plan(NODES, SHORT);
    cluster.site.intercept = ({ method, path }) =>
      method === 'DELETE' && path !== `${hostOf('c001')}/maintenance` ? noAnswer() : undefined;
    await cluster.run(12 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ step: { name: 'stop' } });
    expect(out(NODES).inMaintenance).toEqual(['c002', 'c003', 'c004']);
    const speak = cluster.played.silence('supervision');
    await cluster.run(20 * MINUTE);
    cluster.site.intercept = () => {};
    host(cluster.world, 'c003').faults = FAULT;
    speak();
    await cluster.run(3 * MINUTE);
    expect(sent(PROBE)).toBe(7);
    expect(await cluster.row(id)).toMatchObject({ state: 'held', held: ['c003'] });
    expect((await back()).map(([action, hosts]) => [action, hosts])).toEqual([
      ['End maintenance', 'c001'],
      ['End maintenance', 'c[002,004]'],
      ['Resume', 'c[001-002,004]'],
      ['held', 'c003'],
    ]);
  });

  describe('a probe that could not check', () => {
    const GPUS = ['g001', 'g002'];
    /** Its error is of g002 alone, acknowledged since. */
    const stopIt = () => {
      pushEvent(cluster.world, {
        ts: CLUSTER_NOW,
        host: 'g002',
        src: 'supervision',
        kind: 'Error',
        text: 'Failed: check_prometheus@node_temperature',
        user: 'supervision',
      });
      stopPrometheus(cluster.world, true);
    };

    it('holds the node that it had stopped, and no other', async () => {
      const id = await cluster.plan(GPUS, SHORT);
      stopIt();
      await cluster.run(12 * MINUTE);
      expect(await cluster.row(id)).toMatchObject({ state: 'held', held: ['g002'] });
      expect(out(GPUS).inMaintenance).toEqual(['g002']);
    });

    it('its node waits for its events, and then comes back', async () => {
      const id = await cluster.plan(GPUS, SHORT);
      stopIt();
      cluster.site.intercept = ({ path }) =>
        path === `${hostOf('g001')}/events` ? noAnswer() : undefined;
      await cluster.run(14 * MINUTE);
      expect(await cluster.row(id)).toMatchObject({ step: { name: 'probe' }, state: 'running' });
      expect(out(GPUS).inMaintenance).toEqual(GPUS);
      cluster.site.intercept = () => {};
      await cluster.run(MINUTE);
      expect(await cluster.row(id)).toMatchObject({ state: 'held', held: ['g002'] });
    });

    it('a node with no events in the pack does not come back', async () => {
      const id = await cluster.plan(GPUS, SHORT);
      stopIt();
      cluster.site.intercept = ({ path }) =>
        path === `${hostOf('g001')}/events`
          ? Response.json({ error: 'No events' }, { status: 404 })
          : undefined;
      await cluster.run(12 * MINUTE);
      expect(await cluster.row(id)).toMatchObject({ state: 'held', held: GPUS });
    });

    it('counts the errors of a node from its drain', async () => {
      const id = await cluster.plan(['g001'], {
        drainAt: CLUSTER_NOW + MINUTE,
        startsAt: CLUSTER_NOW + 60 * MINUTE,
        endsAt: CLUSTER_NOW + 70 * MINUTE,
      });
      // 7 days before the drain is after it, 7 days before the maintenance is not.
      pushEvent(cluster.world, {
        ts: CLUSTER_NOW - 7 * DAY + 10 * MINUTE,
        host: 'g001',
        src: 'supervision',
        kind: 'Error',
        text: 'Failed: check_prometheus@node_temperature',
        user: 'supervision',
      });
      stopPrometheus(cluster.world, true);
      await cluster.run(72 * MINUTE);
      expect(await cluster.row(id)).toMatchObject({ state: 'held', held: ['g001'] });
    });
  });
});

it('a failing node whose maintenance a person ends during the resume is held, and the entry says how', async () => {
  const id = await cluster.plan(NODES, SHORT);
  await cluster.run(9 * MINUTE);
  host(cluster.world, 'c002').faults = FAULT;
  await cluster.run(MINUTE + 10 * SECOND);
  expect(await cluster.row(id)).toMatchObject({ step: { name: 'resume' } });
  maintStop(cluster.world, ['c002'], 'Mine', 'jdoe');
  await cluster.run(3 * MINUTE);
  expect(await cluster.row(id)).toMatchObject({ state: 'held', held: ['c002'] });
  expect((await back()).at(-1)![2]).toBe(`${SIGNED}. Failed on c002: it is still drained.`);
});

describe('a cancel', () => {
  it('during the drain: its job goes on, no other is sent, and its nodes come back', async () => {
    const all = nodes(1, 384).filter((_, i) => i % 3 !== 2);
    const id = await cluster.plan(all);
    let cancelled = Promise.resolve();
    cluster.site.intercept = ({ path }) => {
      if (path === 'slurm/api/drain') cancelled = cancel(id);
    };
    await cluster.run(MINUTE);
    await cancelled;
    const drains = cluster.site.calls.filter(({ path }) => path === 'slurm/api/drain');
    expect(drains).toHaveLength(1);
    const first = expand((drains[0]!.body as { hosts: string }).hosts);
    expect(first.length).toBeLessThan(all.length);
    await cluster.run(3 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({
      state: 'cancelled',
      returning: false,
      step: null,
      drained: first,
      held: [],
      failed: [],
    });
    expect(out(all)).toEqual(NOBODY);
    expect(sent('POST slurm/api/drain')).toBe(1);
    expect((await back()).map(([action, hosts]) => [action, hosts])).toEqual([
      ['Resume', fold(first)],
    ]);
  });

  it('during the start: the calls stop, and all the nodes come back', async () => {
    const all = nodes(1, 40);
    const id = await cluster.plan(all);
    let calls = 0;
    let cancelled = Promise.resolve();
    cluster.site.intercept = ({ method, path }) => {
      if (method === 'POST' && path.endsWith('/maintenance') && ++calls === 9) {
        cancelled = cancel(id);
      }
    };
    const states = new Set<string>();
    for (let i = 0; i < 48; i++) {
      await cluster.run(10 * SECOND);
      await cancelled;
      states.add((await cluster.row(id)).state);
    }
    const row = await cluster.row(id);
    expect(row).toMatchObject({ state: 'cancelled', returning: false, held: [], failed: [] });
    expect(row.maintained).toEqual(all.slice(0, 16));
    expect([...states]).toEqual(['scheduled', 'cancelled']);
    expect(out(all)).toEqual(NOBODY);
    expect((await back()).map(([action, hosts]) => [action, hosts])).toEqual([
      ['End maintenance', 'c[001-016]'],
      ['Resume', 'c[001-040]'],
    ]);
  });

  it('the nodes that did not come back are in its held, and those of its drain are not', async () => {
    const busy = [...nodes(100, 200), 'c004'];
    const id = await cluster.plan(NODES);
    await cluster.run(40 * SECOND);
    drain(cluster.world, busy, 'Kernel', 'jdoe');
    await cluster.run(2 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ failed: ['c004'] });
    await cancel(id);
    // Slurm's pack refuses the resume of a node that a job of somebody holds.
    const other = nodes(300, 80);
    cluster.site.intercept = ({ path }) => {
      if (path === 'slurm/api/resume' && sent(RESUME) === 1) {
        drain(cluster.world, ['c002', ...other], 'Kernel', 'jdoe');
      }
    };
    await cluster.run(3 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({
      state: 'cancelled',
      held: ['c002'],
      failed: ['c002', 'c004'],
    });
    expect(sent(RESUME)).toBe(2);
    expect((await back()).slice(-2).map((entry) => entry.slice(0, 2))).toEqual([
      ['Resume', 'c[001,003]'],
      ['held', 'c002'],
    ]);
  });

  it('that nothing had been drained for ends its return', async () => {
    const id = await cluster.plan(NODES);
    cluster.site.intercept = ({ path }) => (path === 'slurm/api/drain' ? noAnswer() : undefined);
    await cluster.run(MINUTE);
    await cancel(id);
    await cluster.run(4 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({
      state: 'cancelled',
      returning: false,
      drained: [],
      held: [],
      step: null,
    });
    expect(await back()).toEqual([]);
  });
});

describe('the resume of a return', () => {
  /** Slurm's list from before the drain, as the pack gives it until it reads Slurm again. */
  function oldList() {
    const asOf = Math.floor((cluster.site.at - MINUTE) / 1000);
    const list = nodes(1, 8).map((name) => ({ host: name, slurm_state: 'idle', reason: '' }));
    return ({ path }: { path: string }) =>
      path === 'slurm/api/hosts'
        ? Response.json({ hosts: list, as_of: asOf, error: null, refresh: 30 })
        : undefined;
  }

  it.each([false, true])(
    'waits for a list from after the drain, a restart between the two: %s',
    async (isRestarted) => {
      const id = await cluster.plan(NODES);
      await cluster.run(70 * SECOND);
      expect(await cluster.row(id)).toMatchObject({ drained: NODES });
      const { slurmUntil } = await cluster.row(id);
      cluster.site.intercept = ({ path }) =>
        path === 'slurm/api/jobs'
          ? Response.json({ jobs: [] })
          : path === 'slurm/api/hosts'
            ? Response.json({
                hosts: NODES.map((name) => ({ host: name, slurm_state: 'idle', reason: '' })),
                as_of: slurmUntil! / 1000,
                error: null,
                refresh: 30,
              })
            : undefined;
      if (isRestarted) await cluster.restart();
      await cancel(id);
      await cluster.run(MINUTE);
      expect(await cluster.row(id)).toMatchObject({ returning: true, step: null });
      cluster.site.intercept = () => {};
      await cluster.run(MINUTE);
      expect(await cluster.row(id)).toMatchObject({ returning: false, held: [] });
      expect(out(NODES)).toEqual(NOBODY);
    }
  );

  it('a list older than three refresh periods brings nobody back', async () => {
    const id = await cluster.plan(NODES, SHORT);
    await cluster.run(9 * MINUTE);
    const intercept = oldList();
    cluster.site.intercept = intercept;
    await cluster.run(5 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'running', returning: true });
    expect(sent(RESUME)).toBe(0);
    cluster.site.intercept = () => {};
    await cluster.run(2 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'ended' });
    expect(out(NODES)).toEqual(NOBODY);
  });

  it('waits for the end of a job whose node set cannot be read', async () => {
    const id = await cluster.plan(NODES, SHORT);
    await cluster.run(9 * MINUTE);
    const unread = { job: 'j9', action: 'drain', by: 'jdoe', reason: 'DIMM', hosts: 'c[001' };
    cluster.site.intercept = ({ path }) =>
      path === 'slurm/api/jobs'
        ? Response.json({ jobs: [{ ...unread, state: 'running', started: 0, ended: null }] })
        : undefined;
    await cluster.run(20 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ returning: true, failed: [] });
    expect(sent(RESUME)).toBe(0);
    // The maintenance does not wait for it, and its entry is written.
    expect(out(NODES)).toEqual({ drained: NODES, inMaintenance: [] });
    expect((await back()).map(([action]) => action)).toEqual(['End maintenance']);
    cluster.site.intercept = () => {};
    await cluster.run(MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'ended', held: [] });
    expect([sent(PROBE), sent(STOP), sent(RESUME)]).toEqual([4, 4, 1]);
  });

  it('whose answer was lost is not sent again: the nodes are read', async () => {
    const id = await cluster.plan(NODES, SHORT);
    cluster.played.loseAnswer('slurm/api/resume');
    await cluster.run(14 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'ended', held: [] });
    expect(sent(RESUME)).toBe(1);
    expect((await back())[1]).toEqual(['Resume', 'c[001-004]', SIGNED]);
  });

  it('that never arrived is sent again, 2 minutes later', async () => {
    const id = await cluster.plan(NODES, SHORT);
    cluster.played.delay('slurm/api/resume');
    await cluster.run(12 * MINUTE);
    expect(sent(RESUME)).toBe(1);
    await cluster.run(MINUTE);
    expect(sent(RESUME)).toBe(2);
    expect(await cluster.row(id)).toMatchObject({ state: 'ended', held: [] });
  });

  it('that the pack does just before it is sent again is followed, and fails nobody', async () => {
    const id = await cluster.plan(NODES, SHORT);
    const { site, played } = cluster;
    const run = played.delay('slurm/api/resume');
    let lists = { at: 0, count: 0 };
    let isDone = false;
    site.intercept = async ({ path }) => {
      if (path !== 'slurm/api/jobs' || isDone) return;
      lists = { at: site.at, count: lists.at === site.at ? lists.count + 1 : 1 };
      // The second list of a tick is the one that is read before a call.
      if (lists.count < 2 || sent(RESUME) === 0) return;
      isDone = true;
      await run();
    };
    await cluster.run(15 * MINUTE);
    expect([isDone, sent(RESUME)]).toEqual([true, 1]);
    expect(await cluster.row(id)).toMatchObject({ state: 'ended', held: [], failed: [] });
    expect(out(NODES)).toEqual(NOBODY);
  });

  it('that the pack does late is waited for, and fails nobody', async () => {
    const all = nodes(18, 100);
    const id = await cluster.plan(all, SHORT);
    const run = cluster.played.delay('slurm/api/resume');
    cluster.site.intercept = async ({ path }) => {
      if (path === 'slurm/api/resume' && sent(RESUME) === 2) await run();
    };
    await cluster.run(15 * MINUTE);
    expect(sent(RESUME)).toBe(2);
    expect(await cluster.row(id)).toMatchObject({ state: 'ended', held: [], failed: [] });
    expect(out(all)).toEqual(NOBODY);
    expect((await back())[1]!.slice(0, 2)).toEqual(['Resume', 'c[018-117]']);
  });

  it('whose job ended with no result is judged on the state of each node', async () => {
    const id = await cluster.plan(NODES, SHORT);
    let ended: number | null = null;
    cluster.site.intercept = ({ path }) => {
      const [job] = cluster.world.actions;
      if (!path.startsWith('slurm/api/jobs/') || job?.action !== 'resume' || sent(RESUME) !== 1) {
        return;
      }
      if (job.ended === null) return;
      if (ended === null) {
        Object.assign(host(cluster.world, 'c004').slurm!, {
          drain: true,
          reason: `[bbui] ${SIGNED}`,
        });
      }
      ended = job.ended / 1000;
      return Response.json({ job: job.id, state: 'failed', started: 0, ended, results: {} });
    };
    await cluster.run(13 * MINUTE);
    const sets = cluster.site.calls.filter(({ path }) => path === 'slurm/api/resume');
    expect(sets.map(({ body }) => body)).toEqual([{ hosts: 'c[001-004]' }, { hosts: 'c004' }]);
    expect(await cluster.row(id)).toMatchObject({ state: 'ended', held: [] });
    expect((await back())[1]).toEqual(['Resume', 'c[001-004]', SIGNED]);
  });

  it('that fails on a node: held if the plan still has it, back if a person was faster', async () => {
    const id = await cluster.plan(NODES, SHORT);
    cluster.site.intercept = ({ path }) => {
      const [job] = cluster.world.actions;
      if (!path.startsWith('slurm/api/jobs/') || job?.action !== 'resume') return;
      if (job.ended === null) return;
      Object.assign(host(cluster.world, 'c003').slurm!, {
        drain: true,
        reason: `[bbui] ${SIGNED}`,
      });
      const results = Object.fromEntries(
        NODES.map((name) => [name, { ok: name < 'c003', detail: `${name} refused` }])
      );
      const ended = job.ended / 1000;
      return Response.json({ job: job.id, state: 'failed', started: 0, ended, results });
    };
    await cluster.run(13 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'held', held: ['c003'] });
    expect(sent(RESUME)).toBe(1);
    expect((await back()).slice(1)).toEqual([
      ['Resume', 'c[001-002]', SIGNED],
      ['held', 'c003', `${SIGNED}. Failed on c003: the node refused.`],
    ]);
  });
});

describe('a return after a restart', () => {
  it('says nothing of a node whose maintenance a person had ended before', async () => {
    const id = await cluster.plan(NODES, SHORT);
    await cluster.run(9 * MINUTE);
    maintStop(cluster.world, ['c001'], 'Mine', 'jdoe');
    resume(cluster.world, ['c001'], 'jdoe');
    // It stops during the end of the maintenance, once two are done.
    cluster.site.intercept = ({ method, path }) => {
      if (method === 'DELETE' && path === `${hostOf('c004')}/maintenance`) noAnswer();
    };
    await cluster.run(70 * SECOND);
    expect(await cluster.row(id)).toMatchObject({ step: { name: 'stop' } });
    await cluster.restart();
    cluster.site.intercept = () => {};
    await cluster.run(3 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'ended', held: [] });
    expect(await back()).toEqual([
      ['End maintenance', 'c[002-003]', SIGNED],
      // Probed again: the new server has not seen its pass.
      ['End maintenance', 'c004', SIGNED],
      ['Resume', 'c[002-004]', SIGNED],
      ['ended', 'c[001-004]', SIGNED],
    ]);
  });

  it('nor of one that a person had resumed before', async () => {
    const id = await cluster.plan(NODES, { ...SHORT, kind: 'drain' });
    await cluster.run(9 * MINUTE);
    resume(cluster.world, ['c001'], 'jdoe');
    cluster.played.loseAnswer('slurm/api/resume');
    await cluster.run(MINUTE);
    expect(await cluster.row(id)).toMatchObject({ step: { name: 'resume' } });
    await cluster.restart();
    await cluster.run(4 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'ended' });
    expect((await back())[0]).toEqual(['Resume', 'c[002-004]', SIGNED]);
  });

  it('during the end of the maintenance leaves the nodes that did not pass, and says why', async () => {
    const id = await cluster.plan(NODES, SHORT);
    await cluster.run(9 * MINUTE);
    host(cluster.world, 'c001').faults = FAULT;
    cluster.site.intercept = ({ method, path }) => {
      if (method === 'DELETE') noAnswer();
      if (method === 'POST' && path === `${hostOf('c002')}/probe`) {
        return Response.json({ error: 'c002 is locked' }, { status: 409 });
      }
    };
    await cluster.run(70 * SECOND);
    expect(await cluster.row(id)).toMatchObject({ step: { name: 'stop' }, failed: ['c002'] });
    await cluster.restart();
    // Both would pass now: nobody has probed them for the plan.
    host(cluster.world, 'c001').faults = {};
    host(cluster.world, 'c001').sup.failed = {};
    cluster.site.intercept = () => {};
    await cluster.run(4 * MINUTE);
    expect(out(NODES).inMaintenance).toEqual(['c001', 'c002']);
    expect(await cluster.row(id)).toMatchObject({ state: 'held', held: ['c001', 'c002'] });
    expect((await back()).at(-1)).toEqual([
      'held',
      'c[001-002]',
      `${SIGNED}. Failed on c001: its checks did not pass. Failed on c002: the node is locked.`,
    ]);
  });
});

describe('a return, and the packs of the site', () => {
  it('a site without Slurm: the end of the maintenance alone', async () => {
    cluster.played.remove('slurm');
    const id = await cluster.plan(NODES, SHORT);
    await cluster.run(12 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'ended', held: [] });
    expect((await back()).map(([action]) => action)).toEqual(['End maintenance', 'ended']);
    expect(out(NODES)).toEqual(NOBODY);
  });

  it('a site without Supervision: the resume alone', async () => {
    cluster.played.remove('supervision');
    const id = await cluster.plan(NODES, { ...SHORT, kind: 'drain' });
    await cluster.run(12 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'ended', held: [] });
    expect((await back()).map(([action]) => action)).toEqual(['Resume', 'ended']);
    expect(out(NODES)).toEqual(NOBODY);
  });

  it('a plan with nothing drained returns though Slurm, seen lately, is gone', async () => {
    const id = await cluster.plan(['mg1', 'io01'], SHORT);
    await cluster.run(9 * MINUTE);
    cluster.played.remove('slurm');
    await cluster.restart();
    await cluster.run(3 * MINUTE);
    expect(cluster.server().reads.pack('slurm')).toBe('absent');
    expect(await cluster.row(id)).toMatchObject({ state: 'ended', held: [] });
  });

  it.each(['slurm', 'supervision'] as const)(
    '%s that goes while the plan has nodes there is silent: it waits',
    async (pack) => {
      const id = await cluster.plan(NODES, SHORT);
      await cluster.run(9 * MINUTE);
      const putBack = cluster.played.remove(pack);
      await cluster.restart();
      await cluster.run(30 * MINUTE);
      expect(cluster.server().reads.pack(pack)).toBe('absent');
      expect(await cluster.row(id)).toMatchObject({ state: 'running', returning: true });
      expect(out(NODES).drained).toEqual(NODES);
      putBack();
      await cluster.run(2 * MINUTE);
      expect(await cluster.row(id)).toMatchObject({ state: 'ended', held: [] });
      expect(out(NODES)).toEqual(NOBODY);
    }
  );

  describe('Slurm that is gone', () => {
    const goneSince = async (seen: number | null, input: Partial<PlanInput> = SHORT) => {
      const id = await cluster.plan(NODES, input);
      await cluster.run(9 * MINUTE);
      cluster.played.remove('slurm');
      await cluster.restart();
      const { repository } = cluster;
      const slurmSeen = () => Promise.resolve(seen);
      Object.assign(repository, { slurmSeen });
      return id;
    };

    it('for 7 days: the plan ends without its resume, and holds what it had drained', async () => {
      const id = await goneSince(CLUSTER_NOW - 7 * DAY);
      const next = await cluster.plan(NODES, {
        drainAt: SHORT.endsAt,
        startsAt: SHORT.endsAt + 5 * MINUTE,
      });
      await cluster.run(3 * MINUTE);
      expect(await cluster.row(id)).toMatchObject({
        state: 'held',
        held: NODES,
        returning: false,
        step: null,
      });
      expect(await back()).toEqual([
        ['End maintenance', 'c[001-004]', SIGNED],
        [
          'held',
          'c[001-004]',
          `${SIGNED}. Failed on c[001-004]: not resumed, Slurm's pack is not found and last ` +
            'answered on 2026-12-21 09:00 UTC.',
        ],
      ]);
      expect((await cluster.row(next)).freedAt).not.toBeNull();
    });

    it('on a cancelled plan too', async () => {
      const id = await goneSince(CLUSTER_NOW - 7 * DAY, { kind: 'drain' });
      await cancel(id);
      await cluster.run(3 * MINUTE);
      expect(await cluster.row(id)).toMatchObject({
        state: 'cancelled',
        held: NODES,
        returning: false,
      });
      const [action, hosts, text] = (await back()).at(-1)!;
      expect([action, hosts]).toEqual(['held', 'c[001-004]']);
      expect(text).toContain("Failed on c[001-004]: not resumed, Slurm's pack is not found");
    });

    it.each(['its answer was lost', 'its job runs'])(
      'during the resume, whose nodes are held: %s',
      async (what) => {
        const all = nodes(18, 100);
        const id = await cluster.plan(all, { ...SHORT, kind: 'drain' });
        if (what === 'its answer was lost') cluster.played.loseAnswer('slurm/api/resume');
        await cluster.run(10 * MINUTE);
        const { step, work } = await cluster.row(id);
        expect(step).toMatchObject({ name: 'resume' });
        expect(work.size).toBe(what === 'its job runs' ? 100 : 0);
        cluster.played.remove('slurm');
        await cluster.restart();
        Object.assign(cluster.repository, { slurmSeen: async () => CLUSTER_NOW - 7 * DAY });
        await cluster.run(3 * MINUTE);
        expect(await cluster.row(id)).toMatchObject({ state: 'held', held: all, step: null });
        expect((await back()).map(([action]) => action)).toEqual(['held']);
      }
    );

    it.each([
      ['a little less than 7 days', CLUSTER_NOW - 7 * DAY + 20 * MINUTE],
      ['a time that nobody knows', null],
    ])('for %s: it waits', async (_, seen) => {
      const id = await goneSince(seen);
      await cluster.run(10 * MINUTE);
      expect(await cluster.row(id)).toMatchObject({ state: 'running', returning: true, held: [] });
    });
  });

  it('one that is silent holds this plan alone, and has one line in the log', async () => {
    const id = await cluster.plan(NODES, SHORT);
    const other = await cluster.plan(['c010'], { ...SHORT, kind: 'drain' });
    await cluster.run(9 * MINUTE);
    cluster.site.intercept = ({ path }) => (/hosts\/[^/]+$/.test(path) ? noAnswer() : undefined);
    await cluster.run(40 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'running', returning: true });
    expect(await cluster.row(other)).toMatchObject({ state: 'ended' });
    expect(cluster.site.lines.filter((line) => line.includes(id))).toEqual([
      'the return of plan p-1 has waited for Supervision for 15 minutes: Supervision did not answer',
    ]);
    cluster.site.intercept = () => {};
    await cluster.run(2 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'ended' });
  }, 20_000);
});

describe('the calls of a return', () => {
  it('a node that somebody takes out of the maintenance first is theirs', async () => {
    const id = await cluster.plan(NODES, SHORT);
    cluster.site.intercept = ({ method, path }) => {
      if (method === 'DELETE' && path === `${hostOf('c002')}/maintenance`) {
        maintStop(cluster.world, ['c002'], 'Mine', 'jdoe');
      }
    };
    await cluster.run(12 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'ended', held: [], failed: [] });
    expect((await back()).map(([action, hosts]) => [action, hosts])).toEqual([
      ['End maintenance', 'c[001,003-004]'],
      ['Resume', 'c[001-004]'],
      ['ended', 'c[001-004]'],
    ]);
  });

  it('an end of maintenance that is refused holds its node', async () => {
    const id = await cluster.plan(NODES, SHORT);
    cluster.site.intercept = ({ method, path }) =>
      method === 'DELETE' && path === `${hostOf('c002')}/maintenance`
        ? Response.json({ error: 'c002 is locked' }, { status: 409 })
        : undefined;
    await cluster.run(12 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'held', held: ['c002'] });
    expect((await back()).at(-1)![2]).toBe(`${SIGNED}. Failed on c002: the node is locked.`);
    expect(out(NODES)).toEqual({ drained: ['c002'], inMaintenance: ['c002'] });
  });

  it('an end of maintenance whose answer was lost is not sent twice', async () => {
    const id = await cluster.plan(NODES, SHORT);
    cluster.site.intercept = ({ method }) => {
      if (method === 'DELETE') cluster.played.loseAnswer(`${hostOf('c002')}/maintenance`);
      cluster.site.intercept = method === 'DELETE' ? () => {} : cluster.site.intercept;
    };
    await cluster.run(13 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'ended', held: [] });
    expect(sent(STOP)).toBe(4);
    expect((await back())[0]).toEqual(['End maintenance', 'c[001-004]', SIGNED]);
  });

  it('goes on at the next tick after a minute, past any lateness', async () => {
    const all = nodes(18, 48);
    const id = await cluster.plan(all, SHORT);
    cluster.site.intercept = async ({ method }) => {
      if (method === 'DELETE' && sent(STOP) % 8 === 0) await cluster.pass(25 * SECOND);
    };
    await cluster.run(10 * MINUTE + 10 * SECOND);
    expect(sent(STOP)).toBe(24);
    expect(await cluster.row(id)).toMatchObject({ step: { name: 'stop' } });
    cluster.site.at += 5 * MINUTE;
    await cluster.server().lease.hold();
    await cluster.run(5 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'ended', held: [] });
    expect(sent(STOP)).toBe(48);
    expect(out(all)).toEqual(NOBODY);
  });

  it('goes on though reading all its nodes takes longer than a minute', async () => {
    const all = nodes(18, 96);
    const id = await cluster.plan(all, SHORT);
    let reads = 0;
    await cluster.run(9 * MINUTE);
    cluster.site.intercept = async ({ method, path }) => {
      if (method !== 'GET' || !/^supervision\/api\/hosts\/[^/]+$/.test(path)) return;
      if (++reads % 8 === 0) await cluster.pass(6 * SECOND);
    };
    await cluster.run(40 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'ended', held: [] });
    expect(out(all)).toEqual(NOBODY);
  });

  it('a node that somebody changed before the 409 was read is not sent again', async () => {
    const id = await cluster.plan(NODES, { ...SHORT, kind: 'drain' });
    let refusals = 0;
    cluster.site.intercept = ({ path }) => {
      if (path !== 'slurm/api/resume' || refusals++ > 0) return;
      resume(cluster.world, ['c002'], 'jdoe');
      advance(cluster.world, cluster.site.at + SECOND);
      drain(cluster.world, ['c002'], 'DIMM', 'jdoe');
      advance(cluster.world, cluster.site.at + 2 * SECOND);
      return Response.json({ error: 'Already in a running job: c002' }, { status: 409 });
    };
    await cluster.run(13 * MINUTE);
    expect(refusals).toBe(2);
    expect(host(cluster.world, 'c002').slurm!.reason).toBe('[jdoe] DIMM');
    expect(out(NODES).drained).toEqual(['c002']);
    expect(await cluster.row(id)).toMatchObject({ state: 'ended', held: [] });
  });

  it('a set longer than 1000 characters goes in several jobs', async () => {
    const all = nodes(1, 384).filter((_, i) => i % 3 !== 2);
    const id = await cluster.plan(all, { ...SHORT, kind: 'drain' });
    await cluster.run(13 * MINUTE);
    expect(sent(RESUME)).toBe(2);
    expect(await cluster.row(id)).toMatchObject({ state: 'ended', held: [] });
    expect(out(all)).toEqual(NOBODY);
  });

  it('a late drain of the plan is waited for, and its node comes back', async () => {
    const all = nodes(1, 100);
    const id = await cluster.plan(all, { ...SHORT, kind: 'drain' });
    await cluster.run(9 * MINUTE + 55 * SECOND);
    const [job] = cluster.world.actions;
    expect(job).toMatchObject({ action: 'drain', by: 'bbui' });
    // The pack does an old call again: 160 ms a node.
    Object.assign(host(cluster.world, 'c100').slurm!, { drain: false, reason: '' });
    drain(cluster.world, all, signed(await cluster.row(id)), 'bbui');
    await cluster.run(3 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'ended', held: [], failed: [] });
    expect(out(all)).toEqual(NOBODY);
  });
});

/** The nodes of each resume that was sent. */
const resumed = () =>
  cluster.site.calls
    .filter(({ path }) => path === 'slurm/api/resume')
    .map(({ body }) => (body as { hosts: string }).hosts);
/** Slurm's pack last answered 30 days ago, and is not found by a new server. */
async function loseSlurm(): Promise<void> {
  cluster.played.remove('slurm');
  await cluster.restart();
  Object.assign(cluster.repository, { slurmSeen: async () => CLUSTER_NOW - 30 * DAY });
}

describe('a node that changes while the others come back', () => {
  /** The probe of c002 lasts 5 minutes: the others wait for it. */
  const slowProbe = () =>
    probeJob('c002', () => {
      const isOver = cluster.site.at >= SHORT.endsAt + 5 * MINUTE;
      return { ended: isOver ? cluster.site.at / 1000 : null };
    });

  it('a person puts it in maintenance: it is theirs', async () => {
    const id = await cluster.plan(NODES, SHORT);
    slowProbe();
    await cluster.run(11 * MINUTE);
    maintStop(cluster.world, ['c001'], 'Mine', 'jdoe');
    maintStart(cluster.world, ['c001'], 'Changing its fan', 'jdoe');
    await cluster.run(6 * MINUTE);
    expect(host(cluster.world, 'c001').sup.maintenance).toMatchObject({ by: 'jdoe' });
    expect(cluster.writes()).not.toContain(`DELETE ${hostOf('c001')}/maintenance`);
    expect(out(NODES).drained).toContain('c001');
    expect((await back())[0]).toEqual(['End maintenance', 'c[003-004]', SIGNED]);
    expect(await cluster.row(id)).toMatchObject({ held: ['c002'] });
  });

  it('it fails a later probe: it is held', async () => {
    const id = await cluster.plan(NODES, SHORT);
    slowProbe();
    await cluster.run(11 * MINUTE);
    host(cluster.world, 'c001').faults = FAULT;
    probe(cluster.world, ['c001'], 'jdoe');
    await cluster.run(6 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'held', held: ['c001', 'c002'] });
    expect(out(NODES).inMaintenance).toEqual(['c001', 'c002']);
  });

  it.each([
    ['takes it', () => maintStart(cluster.world, ['c040'], 'Fan', 'jdoe')],
    ['fails its probe', () => void (host(cluster.world, 'c040').sup.latched = true)],
  ])('each group is read again just before its calls: one that %s', async (what, act) => {
    const all = nodes(18, 40);
    const id = await cluster.plan(all, SHORT);
    cluster.site.intercept = ({ method }) => {
      if (method !== 'DELETE' || sent(STOP) !== 1) return;
      if (what === 'takes it') maintStop(cluster.world, ['c040'], 'Mine', 'jdoe');
      act();
    };
    await cluster.run(13 * MINUTE);
    expect(cluster.writes()).not.toContain(`DELETE ${hostOf('c040')}/maintenance`);
    const held = what === 'takes it' ? [] : ['c040'];
    expect(await cluster.row(id)).toMatchObject({ returning: false, held });
    expect(out(all)).toEqual({ drained: ['c040'], inMaintenance: ['c040'] });
  });

  it('a person takes one back out before its resume: it stays drained', async () => {
    const all = nodes(18, 40);
    const id = await cluster.plan(all, SHORT);
    let isTaken = false;
    cluster.site.intercept = async ({ method }) => {
      if (method !== 'DELETE') return;
      if (sent(STOP) % 8 === 0) await cluster.pass(25 * SECOND);
      // The second tick has read its lists.
      if (sent(STOP) >= 25 && !isTaken) {
        isTaken = true;
        maintStart(cluster.world, ['c018'], 'Fan', 'jdoe');
      }
    };
    await cluster.run(13 * MINUTE);
    expect(isTaken).toBe(true);
    expect(host(cluster.world, 'c018').sup.maintenance).toMatchObject({ by: 'jdoe' });
    expect(out(all).drained).toEqual(['c018']);
    expect(resumed()).toEqual(['c[019-057]']);
    expect(await cluster.row(id)).toMatchObject({ state: 'ended', held: [] });
  });

  it('a person drains one again in Slurm itself before its resume: it stays drained', async () => {
    const all = nodes(18, 40);
    const id = await cluster.plan(all, SHORT);
    const { slurm } = host(cluster.world, 'c018');
    cluster.site.intercept = async ({ method }) => {
      if (method !== 'DELETE') return;
      if (sent(STOP) % 8 === 0) await cluster.pass(25 * SECOND);
      // `scontrol update` leaves no job in the pack, and the second tick has read its lists.
      if (sent(STOP) >= 25) slurm!.reason = 'Disk';
    };
    await cluster.run(13 * MINUTE);
    expect(slurm).toMatchObject({ drain: true, reason: 'Disk' });
    expect(resumed()).toEqual(['c[019-057]']);
    expect(await cluster.row(id)).toMatchObject({ state: 'ended', held: [] });
  });

  it('nor is one resumed that a person takes between two sets', async () => {
    const all = nodes(1, 384).filter((_, i) => i % 3 !== 2);
    const id = await cluster.plan(all, { ...SHORT, kind: 'drain' });
    cluster.site.intercept = ({ path }) => {
      if (path === 'slurm/api/resume' && sent(RESUME) === 1) {
        maintStart(cluster.world, ['c380'], 'Fan', 'jdoe');
      }
    };
    await cluster.run(13 * MINUTE);
    expect(sent(RESUME)).toBe(2);
    expect(out(all)).toEqual({ drained: ['c380'], inMaintenance: ['c380'] });
    expect(await cluster.row(id)).toMatchObject({ state: 'ended', held: [] });
  });

  it('one whose probe was refused stays drained, though a person ends its maintenance', async () => {
    const id = await cluster.plan(NODES, SHORT);
    cluster.site.intercept = ({ method, path }) => {
      if (method === 'POST' && path === `${hostOf('c002')}/probe`) {
        return Response.json({ error: 'c002 is locked' }, { status: 409 });
      }
      if (method === 'DELETE' && host(cluster.world, 'c002').sup.maintenance !== null) {
        maintStop(cluster.world, ['c002'], 'Mine', 'jdoe');
      }
    };
    await cluster.run(12 * MINUTE);
    expect(out(NODES)).toEqual({ drained: ['c002'], inMaintenance: [] });
    expect(await cluster.row(id)).toMatchObject({ state: 'held', held: ['c002'] });
  });

  it('one whose lost call is made again is judged first', async () => {
    const id = await cluster.plan(NODES, SHORT);
    const isStopOf = (name: string) => `DELETE ${hostOf(name)}/maintenance`;
    cluster.site.intercept = ({ method, path }) =>
      ['c002', 'c003'].some((name) => `${method} ${path}` === isStopOf(name))
        ? noAnswer()
        : undefined;
    await cluster.run(10 * MINUTE + 30 * SECOND);
    host(cluster.world, 'c002').sup.latched = true;
    cluster.site.intercept = () => {};
    // The pack may still do it for 2 minutes.
    await cluster.run(90 * SECOND);
    expect(sent(STOP)).toBe(4);
    await cluster.run(2 * MINUTE);
    expect(cluster.writes().filter((call) => call === isStopOf('c002'))).toHaveLength(1);
    expect(cluster.writes().filter((call) => call === isStopOf('c003'))).toHaveLength(2);
    expect(await cluster.row(id)).toMatchObject({ state: 'held', held: ['c002'] });
  });

  it('a lost call says nothing of a node that is in the maintenance of a person', async () => {
    const id = await cluster.plan(NODES, SHORT);
    let isLost = false;
    cluster.site.intercept = ({ method, path }) => {
      if (method !== 'DELETE' || path !== `${hostOf('c002')}/maintenance` || isLost) return;
      isLost = true;
      maintStop(cluster.world, ['c002'], 'Mine', 'jdoe');
      maintStart(cluster.world, ['c002'], 'Fan', 'jdoe');
      noAnswer();
    };
    await cluster.run(13 * MINUTE);
    expect((await back())[0]).toEqual(['End maintenance', 'c[001,003-004]', SIGNED]);
    expect(await cluster.row(id)).toMatchObject({ state: 'ended', held: [] });
  });

  it('nor does a refusal whose node cannot be read', async () => {
    const id = await cluster.plan(NODES, SHORT);
    let isSilent = false;
    cluster.site.intercept = ({ method, path }) => {
      if (method === 'DELETE' && path === `${hostOf('c002')}/maintenance`) {
        isSilent = true;
        return Response.json({ error: 'c002 is locked' }, { status: 409 });
      }
      if (path === hostOf('c002') && isSilent) noAnswer();
    };
    await cluster.run(11 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ step: { name: 'stop' } });
    cluster.site.intercept = () => {};
    maintStop(cluster.world, ['c002'], 'Mine', 'jdoe');
    maintStart(cluster.world, ['c002'], 'Fan', 'jdoe');
    await cluster.run(3 * MINUTE);
    expect((await back())[0]).toEqual(['End maintenance', 'c[001,003-004]', SIGNED]);
  });
});

describe('a node that Supervision says nothing of', () => {
  const MUTE = 'Supervision did not answer for the node';
  const isRead = (name: string) => (call: { method: string; path: string }) =>
    call.method === 'GET' && call.path === hostOf(name);

  it('one that it does not have any more is held, and not resumed', async () => {
    const id = await cluster.plan(NODES, SHORT);
    await cluster.run(9 * MINUTE);
    const { sup } = host(cluster.world, 'c002');
    cluster.site.intercept = async ({ path }) => {
      if (path === hostOf('c002')) return Response.json({ error: 'unknown' }, { status: 404 });
      if (path !== 'supervision/api/hosts') return;
      const list = cluster.world.hosts.filter(({ inv }) => inv.name !== 'c002');
      const hosts = list.map(({ inv, sup }) => ({
        host: inv.name,
        maintenance: sup.maintenance !== null,
      }));
      return Response.json({ hosts });
    };
    await cluster.run(4 * MINUTE);
    expect(sup.maintenance).not.toBeNull();
    expect(out(NODES).drained).toEqual(['c002']);
    expect(await cluster.row(id)).toMatchObject({ state: 'held', held: ['c002'] });
    expect((await back()).at(-1)).toEqual([
      'held',
      'c002',
      `${SIGNED}. Failed on c002: Supervision does not have the node any more.`,
    ]);
  });

  it.each([
    ['its detail', isRead('c001')],
    [
      'the end of its maintenance',
      ({ method, path }: { method: string; path: string }) =>
        method === 'DELETE' && path === `${hostOf('c001')}/maintenance`,
    ],
    [
      'its probe',
      ({ method, path }: { method: string; path: string }) =>
        method === 'POST' && path === `${hostOf('c001')}/probe`,
    ],
  ])('%s has no answer for 15 minutes: it is held, and the others go on', async (_, isMute) => {
    const id = await cluster.plan(NODES, SHORT);
    await cluster.run(9 * MINUTE);
    cluster.site.intercept = (call) => (isMute(call) ? noAnswer() : undefined);
    await cluster.run(14 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'running', failed: [] });
    await cluster.run(6 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({
      state: 'held',
      held: ['c001'],
      failed: ['c001'],
    });
    expect((await back()).at(-1)![2]).toBe(`${SIGNED}. Failed on c001: ${MUTE}.`);
    expect(out(NODES).inMaintenance).toEqual(['c001']);
    expect(out(NODES).drained).toEqual(['c001']);
  });

  it('so it is when its pass gets too old first, and is made again', async () => {
    const id = await cluster.plan(NODES, SHORT);
    await cluster.run(10 * MINUTE);
    cluster.site.intercept = ({ method, path }) => {
      const isLate = cluster.site.at < SHORT.endsAt + 5 * MINUTE;
      if (isLate && method === 'GET' && /^supervision\/api\/hosts\/[^/]+$/.test(path)) noAnswer();
      if (method === 'DELETE' && path === `${hostOf('c001')}/maintenance`) noAnswer();
    };
    await cluster.run(18 * MINUTE);
    // Its pass is of the first minute, its first lost call of the sixth.
    expect(sent(PROBE)).toBe(5);
    expect(await cluster.row(id)).toMatchObject({ state: 'running', failed: [] });
    await cluster.run(5 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'held', held: ['c001'] });
    expect((await back()).at(-1)![2]).toBe(`${SIGNED}. Failed on c001: ${MUTE}.`);
  });

  it('nor does the job of a probe: the others are asked, and go on', async () => {
    const all = nodes(18, 30);
    const id = await cluster.plan(all, SHORT);
    host(cluster.world, 'c030').faults = FAULT;
    const job = new Set<string>();
    cluster.site.intercept = ({ method, path }) => {
      const [, name] = /hosts\/(c0(?:1[89]|2[0-5]))\/probe$/.exec(path) ?? [];
      if (method === 'POST' && name !== undefined) {
        job.add(`x-${name}`);
        return Response.json({ job: `x-${name}` }, { status: 202 });
      }
      if (path.startsWith('supervision/api/jobs/x-')) return new Response('', { status: 500 });
    };
    // A whole group of them comes first.
    await cluster.run(10 * MINUTE + 30 * SECOND);
    const { work } = await cluster.row(id);
    expect(job.size).toBe(8);
    expect(work.size).toBe(30);
    // The others are judged a minute later: they do not wait for the 15 minutes of the first ones.
    await cluster.run(MINUTE);
    const later = await cluster.row(id);
    expect(later.work.get('c030')).toMatchObject({ note: 'its checks do not pass' });
    await cluster.run(20 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'held', held: [...nodes(18, 8), 'c030'] });
    expect((await back()).at(-1)![2]).toContain(MUTE);
  });

  it('two short silences 15 minutes apart are not one of 15 minutes', async () => {
    const id = await cluster.plan(NODES, SHORT);
    const from = SHORT.endsAt;
    const isBetween = (start: number, end: number) =>
      cluster.site.at >= from + start && cluster.site.at < from + end;
    probeJob('c002', () => {
      if (isBetween(0, MINUTE)) noAnswer();
      return { ended: isBetween(0, 14 * MINUTE) ? null : cluster.site.at / 1000 };
    });
    const probes = cluster.site.intercept;
    cluster.site.intercept = (call) => {
      if (isRead('c002')(call) && isBetween(14 * MINUTE, 17 * MINUTE)) noAnswer();
      return probes(call);
    };
    await cluster.run(26 * MINUTE + 30 * SECOND);
    expect(await cluster.row(id)).toMatchObject({ state: 'running', failed: [] });
  });

  it.each([
    ['its detail', isRead('c001')],
    [
      'the end of its maintenance',
      ({ method, path }: { method: string; path: string }) =>
        method === 'DELETE' && path === `${hostOf('c001')}/maintenance`,
    ],
  ])('a clock that is set back starts the 15 minutes of %s again', async (_, isMute) => {
    const id = await cluster.plan(NODES, SHORT);
    await cluster.run(9 * MINUTE);
    cluster.site.intercept = (call) => (isMute(call) ? noAnswer() : undefined);
    await cluster.run(5 * MINUTE);
    cluster.site.at -= 5 * 60 * MINUTE;
    await cluster.run(14 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'running', failed: [] });
    await cluster.run(3 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ failed: ['c001'] });
  });

  it('a single node has no other to compare with: the site does', async () => {
    const id = await cluster.plan(['c001'], SHORT);
    await cluster.run(9 * MINUTE);
    cluster.site.intercept = (call) => (isRead('c001')(call) ? noAnswer() : undefined);
    await cluster.run(17 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'held', held: ['c001'] });
  });

  it('an outage of the whole pack in between starts the 15 minutes again', async () => {
    const id = await cluster.plan(NODES, SHORT);
    await cluster.run(9 * MINUTE);
    cluster.site.intercept = (call) => (isRead('c001')(call) ? noAnswer() : undefined);
    await cluster.run(10 * MINUTE);
    const speak = cluster.played.silence('supervision');
    await cluster.run(20 * MINUTE);
    speak();
    await cluster.run(10 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'running', failed: [] });
    await cluster.run(7 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'held', held: ['c001'] });
  }, 20_000);

  /** The lines of the log on the plan. */
  const linesOf = (id: string) => cluster.site.lines.filter((line) => line.includes(id));
  const WAITED =
    'the return of plan p-1 has waited for Supervision for 15 minutes: Supervision did not answer';

  it.each(['the end of its maintenance', 'its probe'])(
    'a restart in between does not make the plan wait for ever: %s',
    async (what) => {
      const id = await cluster.plan(NODES, SHORT);
      const isEnd = what !== 'its probe';
      const call = isEnd ? `DELETE ${hostOf('c001')}/maintenance` : `POST ${hostOf('c001')}/probe`;
      cluster.site.intercept = ({ method, path }) =>
        `${method} ${path}` === call ? noAnswer() : undefined;
      await cluster.run(13 * MINUTE);
      await cluster.restart();
      await cluster.run(14 * MINUTE);
      expect(await cluster.row(id)).toMatchObject({ state: 'running', failed: [] });
      await cluster.run(6 * MINUTE);
      expect(await cluster.row(id)).toMatchObject({ state: 'held', held: ['c001'] });
      expect((await back()).at(-1)![2]).toBe(`${SIGNED}. Failed on c001: ${MUTE}.`);
      // The node of the probe has failed by the time the line is due.
      expect(linesOf(id)).toEqual(isEnd ? [WAITED] : []);
    }
  );

  it('nor is a plan of one node held for ever by its end of maintenance', async () => {
    const id = await cluster.plan(['c001'], SHORT);
    cluster.site.intercept = ({ method }) => (method === 'DELETE' ? noAnswer() : undefined);
    await cluster.run(24 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'running', failed: [] });
    await cluster.run(6 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'held', held: ['c001'] });
    expect(linesOf(id)).toEqual([WAITED]);
  });

  it.each([
    ['ends of maintenance', STOP],
    ['probes', PROBE],
  ])('a pack that takes no more calls after the first %s fails nobody', async (_, what) => {
    const all = nodes(18, 40);
    const id = await cluster.plan(all, SHORT);
    cluster.site.intercept = ({ method, path }) =>
      method !== 'GET' &&
      path.startsWith('supervision') &&
      sent(what) > 8 &&
      cluster.site.at < SHORT.endsAt + 20 * MINUTE
        ? new Response('', { status: 500 })
        : undefined;
    await cluster.run(29 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'running', failed: [] });
    await cluster.run(8 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'ended', held: [] });
    expect(out(all)).toEqual(NOBODY);
  });

  it('eight nodes whose probe has no answer do not hold up the ninth', async () => {
    const all = nodes(18, 9);
    const mute = all.slice(0, 8);
    const id = await cluster.plan(all, SHORT);
    cluster.site.intercept = ({ method, path }) =>
      method === 'POST' && mute.some((name) => path === `${hostOf(name)}/probe`)
        ? new Response('', { status: 500 })
        : undefined;
    await cluster.run(40 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'held', held: mute });
    expect(out(['c026'])).toEqual(NOBODY);
  });

  it('when it answers no call that changes something, the plan waits, and the log says so once', async () => {
    const id = await cluster.plan(NODES, SHORT);
    cluster.site.intercept = ({ method, path }) =>
      method !== 'GET' && path.startsWith('supervision') && sent(STOP) > 0 ? noAnswer() : undefined;
    await cluster.run(60 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'running', failed: [] });
    expect(linesOf(id)).toEqual([WAITED]);
  }, 20_000);

  it('a clock that is set back is no answer to the calls before it', async () => {
    const all = nodes(18, 16);
    const id = await cluster.plan(all, SHORT);
    await cluster.run(9 * MINUTE + 50 * SECOND);
    cluster.site.intercept = ({ method, path }) =>
      method !== 'GET' && path.startsWith('supervision') && sent(STOP) > 8 ? noAnswer() : undefined;
    await cluster.run(3 * MINUTE);
    expect(sent(STOP)).toBeGreaterThan(8);
    cluster.site.at -= 60 * MINUTE;
    await cluster.run(40 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'running', failed: [] });
    cluster.site.intercept = () => {};
    await cluster.run(5 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'ended', held: [] });
  }, 20_000);

  it('two calls with no answer are not one silence when one between them had an answer', async () => {
    const id = await cluster.plan(NODES, SHORT);
    // The probe of c002 lasts 14 minutes: the passes of the others are too old after it.
    probeJob('c002', () => {
      const isOver = cluster.site.at >= SHORT.endsAt + 14 * MINUTE;
      return { ended: isOver ? cluster.site.at / 1000 : null };
    });
    const probes = cluster.site.intercept;
    let asked = 0;
    cluster.site.intercept = (call) => {
      const isProbe = call.method === 'POST' && call.path === `${hostOf('c001')}/probe`;
      // Its first call has no answer, nor has the one that comes 15 minutes later.
      if (isProbe && [1, 3].includes(++asked)) noAnswer();
      // The ends wait until the passes are too old.
      if (call.method === 'DELETE' && cluster.site.at < SHORT.endsAt + 16 * MINUTE) noAnswer();
      return probes(call);
    };
    await cluster.run(30 * MINUTE);
    expect(asked).toBe(4);
    expect(await cluster.row(id)).toMatchObject({ failed: ['c002'] });
  });

  it('one node is probed again to tell whether the pack takes calls, and no more', async () => {
    const all = nodes(18, 20);
    const id = await cluster.plan(all, SHORT);
    probeJob('c019', () => ({ ended: null }));
    const probes = cluster.site.intercept;
    cluster.site.intercept = (call) => {
      if (call.method === 'POST' && call.path === `${hostOf('c018')}/probe`) noAnswer();
      return probes(call);
    };
    const others = () =>
      cluster.writes().filter((call) => PROBE.test(call) && !/c01[89]/.test(call)).length;
    await cluster.run(24 * MINUTE + 50 * SECOND);
    expect(others()).toBe(18);
    await cluster.run(10 * SECOND);
    expect((await cluster.row(id)).work.get('c018')).toMatchObject({ note: MUTE });
    expect(others()).toBe(19);
  });

  describe('one whose calls have no answer any more, once its first probe has ended', () => {
    const isWrite = ({ method, path }: { method: string; path: string }, name: string) =>
      method !== 'GET' && path.startsWith(`${hostOf(name)}/`);
    /** The probes that were asked for beside those of c001. */
    const others = () =>
      cluster.writes().filter((call) => PROBE.test(call) && !call.includes('c001')).length;

    it('it is held, and those whose maintenance has ended are resumed', async () => {
      const id = await cluster.plan(NODES, SHORT);
      cluster.site.intercept = (call) =>
        isWrite(call, 'c001') && sent(STOP) > 0 ? noAnswer() : undefined;
      await cluster.run(50 * MINUTE);
      expect(await cluster.row(id)).toMatchObject({
        state: 'held',
        held: ['c001'],
        failed: ['c001'],
      });
      expect(out(NODES)).toEqual({ drained: ['c001'], inMaintenance: ['c001'] });
      expect((await back()).at(-1)![2]).toBe(`${SIGNED}. Failed on c001: ${MUTE}.`);
      // One of the others was probed once more, to tell whether the pack takes calls.
      expect(others()).toBe(4);
    });

    it('after a restart too', async () => {
      const id = await cluster.plan(NODES, SHORT);
      const isLost = (call: { method: string; path: string }) =>
        isWrite(call, 'c001') && (call.method === 'DELETE' || sent(STOP) > 4);
      cluster.site.intercept = (call) => (isLost(call) ? noAnswer() : undefined);
      await cluster.run(13 * MINUTE);
      await cluster.restart();
      cluster.site.intercept = (call) => (isWrite(call, 'c001') ? noAnswer() : undefined);
      await cluster.run(30 * MINUTE);
      expect(await cluster.row(id)).toMatchObject({ state: 'held', held: ['c001'] });
      expect(out(NODES)).toEqual({ drained: ['c001'], inMaintenance: ['c001'] });
    });

    it('though Slurm has no answer for a moment every 10 minutes', async () => {
      const id = await cluster.plan(NODES, SHORT);
      cluster.site.intercept = (call) => {
        const { at } = cluster.site;
        const isPause = at > SHORT.endsAt + MINUTE && (at - SHORT.endsAt) % (10 * MINUTE) === 0;
        if (isPause && call.path.startsWith('slurm')) noAnswer();
        if (isWrite(call, 'c001') && sent(STOP) > 0) noAnswer();
      };
      await cluster.run(60 * MINUTE);
      expect(await cluster.row(id)).toMatchObject({ state: 'held', held: ['c001'] });
      expect(out(NODES)).toEqual({ drained: ['c001'], inMaintenance: ['c001'] });
    });

    it('with no other node but one that never was in maintenance', async () => {
      const two = ['c001', 'c002'];
      const id = await cluster.plan(two, SHORT);
      cluster.site.intercept = (call) => {
        if (call.method === 'POST' && call.path === `${hostOf('c002')}/maintenance`) {
          return Response.json({ error: 'c002 is locked' }, { status: 409 });
        }
        if (call.path === `${hostOf('c001')}/probe`) noAnswer();
      };
      await cluster.run(9 * MINUTE);
      expect(await cluster.row(id)).toMatchObject({ drained: two, maintained: ['c001'] });
      await cluster.run(20 * MINUTE);
      expect(await cluster.row(id)).toMatchObject({ returning: false, failed: two });
      expect(out(two)).toEqual({ drained: ['c001'], inMaintenance: ['c001'] });
      expect(others()).toBe(1);
    });

    it('a node that somebody took, or that does not pass, is not probed for that', async () => {
      const three = ['c001', 'c002', 'c003'];
      const id = await cluster.plan(three, SHORT);
      await cluster.run(9 * MINUTE);
      host(cluster.world, 'c002').faults = FAULT;
      cluster.site.intercept = ({ method, path }) => {
        if (path === `${hostOf('c001')}/probe`) noAnswer();
        if (method !== 'POST' || path !== `${hostOf('c003')}/probe`) return;
        maintStop(cluster.world, ['c003'], 'Mine', 'jdoe');
        maintStart(cluster.world, ['c003'], 'Fan', 'jdoe');
      };
      await cluster.run(40 * MINUTE);
      expect(others()).toBe(2);
      expect(await cluster.row(id)).toMatchObject({ returning: true, failed: [] });
      expect(linesOf(id)).toEqual([WAITED]);
    });

    it('nor is one that may be in maintenance, since its start had no answer', async () => {
      const two = ['c001', 'c002'];
      const id = await cluster.plan(two, SHORT);
      cluster.site.intercept = (call) => {
        const { method, path } = call;
        if (path === `${hostOf('c001')}/probe`) noAnswer();
        if (method === 'POST' && path === `${hostOf('c002')}/maintenance`) {
          maintStart(cluster.world, ['c002'], SIGNED, 'bbui');
          noAnswer();
        }
        if (isRead('c002')(call)) noAnswer();
      };
      await cluster.run(60 * MINUTE);
      expect(await cluster.row(id)).toMatchObject({
        returning: true,
        maintained: two,
        failed: ['c002'],
      });
      expect(others()).toBe(0);
    }, 20_000);

    it('an answer that names no job is none, and tells nothing of the pack', async () => {
      const id = await cluster.plan(NODES, SHORT);
      let isMute = true;
      cluster.site.intercept = (call) => {
        if (!isMute || sent(STOP) === 0) return;
        if (isWrite(call, 'c001')) noAnswer();
        if (call.path.endsWith('/probe')) return Response.json({});
      };
      await cluster.run(60 * MINUTE);
      expect(others()).toBeGreaterThan(6);
      expect(await cluster.row(id)).toMatchObject({ returning: true, failed: [] });
      isMute = false;
      await cluster.run(5 * MINUTE);
      expect(await cluster.row(id)).toMatchObject({ state: 'ended', held: [] });
    }, 20_000);

    it('when the pack takes no call at all, nobody fails, and one node is probed a tick', async () => {
      const id = await cluster.plan(NODES, SHORT);
      const probed = new Map<number, string[]>();
      let isMute = true;
      cluster.site.intercept = (call) => {
        if (!isMute || call.method === 'GET' || !call.path.startsWith('supervision')) return;
        if (sent(STOP) === 0 || (sent(STOP) <= 4 && !isWrite(call, 'c001'))) return;
        const { at } = cluster.site;
        if (!isWrite(call, 'c001')) probed.set(at, [...(probed.get(at) ?? []), call.path]);
        noAnswer();
      };
      await cluster.run(60 * MINUTE);
      expect(await cluster.row(id)).toMatchObject({ returning: true, failed: [] });
      expect(probed.size).toBeGreaterThan(6);
      expect([...probed.values()].every((paths) => paths.length === 1)).toBe(true);
      // Each in its turn: the calls for one of them may have no answer either.
      expect(new Set([...probed.values()].flat()).size).toBe(3);
      isMute = false;
      await cluster.run(5 * MINUTE);
      expect(await cluster.row(id)).toMatchObject({ state: 'ended', held: [] });
    }, 20_000);
  });

  it('a step whose reads last longer than 5 minutes does not start the 15 minutes again', async () => {
    const all = nodes(18, 96);
    const mute = all.filter((_, i) => i % 8 === 0);
    const id = await cluster.plan(all, SHORT);
    await cluster.run(9 * MINUTE);
    cluster.site.intercept = async (call) => {
      if (!mute.some((name) => isRead(name)(call))) return;
      await cluster.pass(30 * SECOND);
      noAnswer();
    };
    await cluster.run(90 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'held', held: mute });
  }, 20_000);

  it.each([
    ['the ends of maintenance', 'DELETE', '/maintenance'],
    ['the probes', 'POST', '/probe'],
  ])('a pack that was down during %s: one call lost after it fails nobody', async (...said) => {
    const [, method, what] = said;
    const all = nodes(18, 16);
    const id = await cluster.plan(all, SHORT);
    let downUntil: number | null = null;
    let lost = 0;
    cluster.site.intercept = (call) => {
      if (!call.path.startsWith('supervision')) return;
      if (call.method === method && call.path.endsWith(what)) {
        downUntil ??= cluster.site.at + 20 * MINUTE;
      }
      if (downUntil === null) return;
      if (cluster.site.at < downUntil) noAnswer();
      if (call.method === method && call.path === hostOf('c018') + what && lost++ === 0) noAnswer();
    };
    await cluster.run(60 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'ended', held: [] });
    expect(lost).toBeGreaterThan(1);
  });

  it('two silences with nothing asked in between are not one of 15 minutes', async () => {
    const id = await cluster.plan(NODES, SHORT);
    await cluster.run(9 * MINUTE + 50 * SECOND);
    cluster.site.intercept = (call) => (isRead('c001')(call) ? noAnswer() : undefined);
    await cluster.run(20 * SECOND);
    // The machine sleeps.
    cluster.site.at += 20 * MINUTE;
    await cluster.run(10 * SECOND);
    cluster.site.intercept = () => {};
    await cluster.run(5 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'ended', held: [] });
    expect(linesOf(id)).toEqual([]);
  });

  it('one whose calls all last 30 seconds is one', async () => {
    const id = await cluster.plan(NODES, SHORT);
    await cluster.run(9 * MINUTE);
    cluster.site.intercept = async (call) => {
      if (!isRead('c001')(call)) return;
      await cluster.pass(30 * SECOND);
      noAnswer();
    };
    await cluster.run(22 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'held', held: ['c001'] });
  });

  it('another node that has no answer either does not make the pack look down', async () => {
    const two = ['c050', 'c051'];
    const id = await cluster.plan(two, SHORT);
    await cluster.run(9 * MINUTE);
    let broken: string | undefined;
    cluster.site.intercept = ({ method, path }) => {
      const [, name] = /^supervision\/api\/hosts\/([^/?]+)$/.exec(path) ?? [];
      if (method !== 'GET' || name === undefined) return;
      // The first one that is asked for beside those of the plan.
      if (!two.includes(name)) broken ??= name;
      if (two.includes(name) || name === broken) noAnswer();
    };
    await cluster.run(17 * MINUTE);
    expect(broken).toBeDefined();
    expect(await cluster.row(id)).toMatchObject({ state: 'held', held: two });
  });

  it('nor is there an end to the wait for Slurm, which the log says too', async () => {
    const id = await cluster.plan(NODES, { ...SHORT, kind: 'drain' });
    cluster.site.intercept = ({ path }) =>
      path === 'slurm/api/resume' ? new Response('', { status: 500 }) : undefined;
    await cluster.run(60 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'running', failed: [] });
    expect(cluster.site.lines.filter((line) => line.includes(id))).toEqual([
      'the return of plan p-1 has waited for Slurm for 15 minutes: Slurm did not answer',
    ]);
  }, 20_000);

  it('a clock that is set back does not keep that line from the log', async () => {
    const id = await cluster.plan(NODES, { ...SHORT, kind: 'drain' });
    cluster.site.intercept = ({ path }) =>
      path === 'slurm/api/resume' ? new Response('', { status: 500 }) : undefined;
    await cluster.run(12 * MINUTE);
    cluster.site.at -= 5 * 60 * MINUTE;
    await cluster.run(17 * MINUTE);
    expect(cluster.site.lines.filter((line) => line.includes(id))).toHaveLength(1);
  }, 20_000);

  it('a start that was cancelled closes without it, and its return holds it', async () => {
    const id = await cluster.plan(NODES);
    cluster.played.loseAnswer(`${hostOf('c001')}/maintenance`);
    await cluster.run(5 * MINUTE);
    await cancel(id);
    cluster.site.intercept = (call) => (isRead('c001')(call) ? noAnswer() : undefined);
    await cluster.run(14 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ step: { name: 'start' } });
    await cluster.run(4 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({
      state: 'cancelled',
      returning: false,
      maintained: NODES,
      held: ['c001'],
    });
    expect(out(NODES)).toEqual({ drained: ['c001'], inMaintenance: ['c001'] });
  });

  it('a resume waits for who holds the node', async () => {
    const id = await cluster.plan(NODES, { ...SHORT, kind: 'drain' });
    await cluster.run(9 * MINUTE);
    maintStart(cluster.world, ['c002'], 'Fan', 'jdoe');
    cluster.site.intercept = (call) => (isRead('c002')(call) ? noAnswer() : undefined);
    await cluster.run(5 * MINUTE);
    expect(resumed()).toEqual(['c[001,003-004]']);
    expect(await cluster.row(id)).toMatchObject({ state: 'running', step: { name: 'resume' } });
    cluster.site.intercept = () => {};
    await cluster.run(MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'ended', held: [] });
    expect(out(NODES).drained).toEqual(['c002']);
    expect(sent(RESUME)).toBe(1);
  });

  it('so does the last write, for a node that may still be held', async () => {
    const id = await cluster.plan(NODES, SHORT);
    await cluster.run(9 * MINUTE);
    host(cluster.world, 'c002').faults = FAULT;
    cluster.site.intercept = (call) =>
      isRead('c002')(call) && sent(RESUME) > 0 ? noAnswer() : undefined;
    await cluster.run(5 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'running', returning: true });
    cluster.site.intercept = () => {};
    await cluster.run(MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'held', held: ['c002'] });
  });
});

describe('a return without Slurm', () => {
  it('a drain that is open when it goes for good closes, and its nodes are held', async () => {
    const id = await cluster.plan(NODES);
    cluster.played.loseAnswer('slurm/api/drain');
    await cluster.run(MINUTE);
    await cancel(id);
    await loseSlurm();
    await cluster.run(3 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({
      state: 'cancelled',
      returning: false,
      step: null,
      drained: NODES,
      held: NODES,
    });
  });

  it('so does one whose job was under way, and the plan does not start', async () => {
    const all = nodes(1, 100);
    const id = await cluster.plan(all);
    await cluster.run(MINUTE);
    expect((await cluster.row(id)).work.size).toBe(100);
    await loseSlurm();
    await cluster.run(3 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ step: null, drainRan: true, drained: all });
    await cluster.run(5 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'scheduled', maintained: [] });
    expect(out(all).inMaintenance).toEqual([]);
  });

  it('a start that is open when it goes for good goes on', async () => {
    const id = await cluster.plan(NODES);
    cluster.played.loseAnswer(`${hostOf('c001')}/maintenance`);
    await cluster.run(5 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ step: { name: 'start' } });
    await loseSlurm();
    await cluster.run(3 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({
      state: 'running',
      step: null,
      maintained: NODES,
      failed: [],
    });
  });

  it('and takes the nodes that are left: no word of Slurm is not a node back in service', async () => {
    const id = await cluster.plan(NODES);
    let isDeaf = true;
    cluster.site.intercept = ({ method, path }) =>
      isDeaf && method === 'POST' && path === `${hostOf('c003')}/maintenance`
        ? noAnswer()
        : undefined;
    await cluster.run(5 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ step: { name: 'start' } });
    expect(out(NODES).inMaintenance).toEqual(['c001', 'c002', 'c004']);
    await loseSlurm();
    isDeaf = false;
    await cluster.run(5 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({
      state: 'running',
      step: null,
      maintained: NODES,
    });
    expect((await cluster.entries()).at(-1)!.text).toBe(SIGNED);
  });

  it('a node that had failed before keeps its own reason', async () => {
    const id = await cluster.plan(NODES, SHORT);
    cluster.site.intercept = ({ method, path }) =>
      method === 'POST' && path === `${hostOf('c002')}/probe`
        ? Response.json({ error: 'c002 is locked' }, { status: 409 })
        : undefined;
    await cluster.run(10 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ step: { name: 'probe' } });
    await loseSlurm();
    await cluster.run(5 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'held', held: NODES });
    const said = (await back()).at(-1)![2]!;
    expect(said).toContain('c002: the node is locked');
    expect(said).toContain('c[001,003-004]: not resumed');
  });

  it('a plan with nothing drained does not wait for a silent one', async () => {
    const id = await cluster.plan(['mg1', 'io01'], SHORT);
    await cluster.run(9 * MINUTE);
    cluster.played.silence('slurm');
    await cluster.restart();
    await cluster.run(3 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'ended', held: [] });
  });

  it('then a node with a probe not checked is held: only Slurm could say why it was out', async () => {
    const id = await cluster.plan(['g001', 'g002'], SHORT);
    await cluster.run(9 * MINUTE);
    // Nothing of the plan is drained: a person has given both back.
    await cluster.change(id, { drained: [] });
    stopPrometheus(cluster.world, true);
    cluster.played.silence('slurm');
    await cluster.run(4 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'held', held: ['g001', 'g002'] });
  });
});

describe('a return, its servers and its clock', () => {
  it('a probe that still runs after a restart is followed, and has 15 minutes from there', async () => {
    const id = await cluster.plan(NODES, SHORT);
    let isOver = false;
    let started = 0;
    cluster.site.intercept = ({ method, path }) => {
      if (method === 'POST' && path === `${hostOf('c002')}/probe`) {
        // The clock of the pack is 20 minutes behind.
        started = cluster.site.at / 1000 - 20 * 60;
        return Response.json({ job: 'x1' }, { status: 202 });
      }
      if (path !== 'supervision/api/jobs/x1') return;
      const ended = isOver ? started + 60 : null;
      return Response.json({ job: 'x1', host: 'c002', state: 'running', started, ended });
    };
    await cluster.run(10 * MINUTE + 30 * SECOND);
    await cluster.restart();
    await cluster.run(12 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ step: { name: 'probe' }, failed: [] });
    probe(cluster.world, ['c002'], 'jdoe');
    isOver = true;
    await cluster.run(2 * MINUTE);
    expect(cluster.writes().filter((call) => call.endsWith('c002/probe'))).toHaveLength(1);
    expect(await cluster.row(id)).toMatchObject({ state: 'ended', held: [] });
  });

  it('one that ended while no server ran is made again: nobody knows how old it is', async () => {
    const id = await cluster.plan(NODES, SHORT);
    await cluster.run(10 * MINUTE);
    cluster.site.at += 60 * MINUTE;
    host(cluster.world, 'c003').faults = FAULT;
    await cluster.restart();
    await cluster.run(2 * MINUTE);
    expect(sent(PROBE)).toBe(8);
    expect(await cluster.row(id)).toMatchObject({ state: 'held', held: ['c003'] });
  });

  it('so is one whose job the pack has dropped meanwhile', async () => {
    const id = await cluster.plan(NODES, SHORT);
    await cluster.run(10 * MINUTE);
    await cluster.restart();
    cluster.site.intercept = ({ path }) =>
      path.startsWith('supervision/api/jobs/') && sent(PROBE) === 4
        ? Response.json({ error: 'No job' }, { status: 404 })
        : undefined;
    await cluster.run(2 * MINUTE);
    expect(sent(PROBE)).toBe(8);
    expect(await cluster.row(id)).toMatchObject({ state: 'ended', held: [] });
  });

  it('one that names a job the pack does not have, with no new pass, proves nothing', async () => {
    const id = await cluster.plan(NODES, SHORT);
    cluster.site.intercept = ({ method, path }) => {
      if (method === 'POST' && path === `${hostOf('c002')}/probe`) {
        return Response.json({ job: 'x1' }, { status: 202 });
      }
      if (path === 'supervision/api/jobs/x1') {
        return Response.json({ error: 'No job' }, { status: 404 });
      }
    };
    await cluster.run(12 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'held', held: ['c002'] });
    expect(out(NODES)).toEqual({ drained: ['c002'], inMaintenance: ['c002'] });
  });

  it('a restart during the probes sends none to a node on which a step failed', async () => {
    const id = await cluster.plan(NODES, { endsAt: CLUSTER_NOW + 40 * MINUTE });
    let isMute = false;
    cluster.site.intercept = ({ method, path }) => {
      if (method === 'POST' && path === `${hostOf('c002')}/maintenance`) {
        // The pack does it, and says nothing of the node from there.
        maintStart(cluster.world, ['c002'], SIGNED, 'bbui');
        isMute = true;
      }
      if (isMute && path.startsWith(hostOf('c002'))) noAnswer();
    };
    await cluster.run(39 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ maintained: NODES, failed: ['c002'] });
    // It answers again, and the probe of c003 lasts over the restart.
    let isOver = false;
    probeJob('c003', () => ({ ended: isOver ? cluster.site.at / 1000 : null }));
    await cluster.run(MINUTE + 20 * SECOND);
    expect((await cluster.row(id)).step?.name).toBe('probe');
    await cluster.restart();
    isOver = true;
    await cluster.run(25 * MINUTE);
    expect(cluster.writes()).not.toContain(`POST ${hostOf('c002')}/probe`);
    expect(await cluster.row(id)).toMatchObject({ state: 'held', returning: false });
    expect(out(['c002'])).toEqual({ drained: ['c002'], inMaintenance: ['c002'] });
  });

  it('so is a pass that only another server has seen', async () => {
    const id = await cluster.plan(NODES, SHORT);
    cluster.site.intercept = ({ method }) => (method === 'DELETE' ? noAnswer() : undefined);
    await cluster.run(10 * MINUTE + 30 * SECOND);
    expect(await cluster.row(id)).toMatchObject({ step: { name: 'stop' } });
    await cluster.restart();
    cluster.site.intercept = () => {};
    await cluster.run(4 * MINUTE);
    expect(sent(PROBE)).toBe(8);
    expect(await cluster.row(id)).toMatchObject({ state: 'ended', held: [] });
  });

  it('a clock that is set back gives a probe 15 minutes from there, and no more', async () => {
    const id = await cluster.plan(NODES, SHORT);
    probeJob('c002', () => ({ ended: null }));
    await cluster.run(10 * MINUTE + 30 * SECOND);
    cluster.site.at -= 5 * 60 * MINUTE;
    await cluster.run(14 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ step: { name: 'probe' }, failed: [] });
    await cluster.run(2 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ failed: ['c002'] });
  });

  it('nor does it make a pass young for longer', async () => {
    const id = await cluster.plan(NODES, SHORT);
    let isOver = false;
    probeJob('c002', () => ({ ended: isOver ? cluster.site.at / 1000 : null }));
    await cluster.run(10 * MINUTE + 30 * SECOND);
    cluster.site.at -= 5 * MINUTE;
    await cluster.run(14 * MINUTE + 50 * SECOND);
    const speak = cluster.played.silence('supervision');
    await cluster.run(MINUTE);
    isOver = true;
    speak();
    await cluster.run(2 * MINUTE);
    // Those of the three others are made again.
    expect(sent(PROBE)).toBe(7);
    expect(await cluster.row(id)).toMatchObject({ returning: false });
  });

  it('a server that loses the lease stops, and the next one ends the return once', async () => {
    const all = nodes(18, 24);
    const id = await cluster.plan(all, SHORT);
    await cluster.run(10 * MINUTE);
    const { repository, site } = cluster;
    const other = createLease({ repository, holder: 'another', now: () => site.at });
    let taken: Promise<boolean> | null = null;
    site.intercept = ({ method }) => {
      if (method !== 'DELETE' || taken !== null) return;
      site.at += 61 * SECOND;
      taken = other.hold();
    };
    // Its heartbeat is too old by then: it asks for nothing more.
    await cluster.run(10 * SECOND);
    expect(await taken).toBe(true);
    await expect(cluster.run(10 * SECOND)).rejects.toThrow('another server has the lease');
    expect(sent(STOP)).toBe(1);
    expect(await back()).toEqual([]);
    await other.release();
    await cluster.restart();
    await cluster.run(5 * MINUTE);
    expect(sent(STOP)).toBe(24);
    expect(await cluster.row(id)).toMatchObject({ state: 'ended', held: [] });
    expect((await back()).map(([action, hosts]) => [action, hosts])).toEqual([
      ['End maintenance', 'c018'],
      ['End maintenance', 'c[019-041]'],
      ['Resume', 'c[018-041]'],
      ['ended', 'c[018-041]'],
    ]);
  });

  it('a server that gets the lease back starts from the row, not from what it knew', async () => {
    const id = await cluster.plan(NODES, SHORT);
    await cluster.run(10 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ step: { name: 'probe' } });
    const { repository, site } = cluster;
    const other = createLease({ repository, holder: 'another', now: () => site.at });
    site.at += 61 * SECOND;
    expect(await other.hold()).toBe(true);
    const { work } = await cluster.row(id);
    work.set('c002', { job: null, note: 'the node is locked' });
    await cluster.change(id, { work });
    await other.release();
    await cluster.run(3 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ held: ['c002'], failed: ['c002'] });
  });

  it('a step that another server has closed sends nothing more', async () => {
    const all = nodes(18, 24);
    const id = await cluster.plan(all, SHORT);
    let closed = Promise.resolve();
    cluster.site.intercept = ({ method }) => {
      if (method === 'DELETE' && sent(STOP) === 1) closed = cluster.change(id, { step: null });
    };
    await cluster.run(10 * MINUTE + 10 * SECOND);
    await closed;
    expect(sent(STOP)).toBe(8);
  });

  it('nor does a plan that another one has finished get a second end', async () => {
    const id = await cluster.plan(NODES, { ...SHORT, kind: 'drain' });
    await cluster.run(9 * MINUTE + 50 * SECOND);
    let finished: Promise<void> | null = null;
    cluster.site.intercept = async ({ path }) => {
      if (path !== 'slurm/api/jobs' || finished !== null) return;
      finished = cluster.change(id, { state: 'ended', returning: false });
      await finished;
    };
    await cluster.run(MINUTE);
    expect(finished).not.toBeNull();
    expect(await cluster.row(id)).toMatchObject({ state: 'ended', step: null });
    expect(await back()).toEqual([]);
    expect(sent(RESUME)).toBe(0);
  });

  it('a list of Slurm from before the end of the resume says nothing of its nodes', async () => {
    const id = await cluster.plan(NODES, { ...SHORT, kind: 'drain' });
    let isOld = true;
    let ended = 0;
    cluster.site.intercept = ({ path }) => {
      const [job] = cluster.world.actions;
      if (job?.action !== 'resume' || job.ended === null || !isOld) return;
      if (path.startsWith('slurm/api/jobs/')) {
        ended = cluster.site.at / 1000;
        return Response.json({ job: job.id, state: 'failed', started: 0, ended, results: {} });
      }
      // The pack does not list it any more.
      if (path === 'slurm/api/jobs') return Response.json({ jobs: [] });
      if (path !== 'slurm/api/hosts') return;
      const reason = `[bbui] ${SIGNED}`;
      const hosts = NODES.map((name) => ({ host: name, slurm_state: 'drained', reason }));
      return Response.json({ hosts, as_of: ended, error: null, refresh: 30 });
    };
    await cluster.run(11 * MINUTE);
    expect(ended).toBeGreaterThan(0);
    expect(sent(RESUME)).toBe(1);
    isOld = false;
    await cluster.run(MINUTE);
    expect(sent(RESUME)).toBe(1);
    expect(await cluster.row(id)).toMatchObject({ state: 'ended', held: [] });
    expect((await back())[0]).toEqual(['Resume', 'c[001-004]', SIGNED]);
  });
});
