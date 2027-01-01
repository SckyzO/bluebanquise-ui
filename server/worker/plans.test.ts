import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { expand, fold } from '../../src/data/nodeset';
import { createPlan } from '../../src/sim/planner';
import { drain, resume } from '../../src/sim/slurm-actions';
import { maintStart, maintStop } from '../../src/sim/supervision';
import { advance, host, type World } from '../../src/sim/world';
import { startedNow } from '../../src/store/plans';
import { CommitUnknown } from '../db/database';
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
const NODES = ['c001', 'c002', 'c003', 'c004'];
const nodes = (from: number, count: number) =>
  Array.from({ length: count }, (_, i) => `c${String(from + i).padStart(3, '0')}`);

const DRAIN = 'POST slurm/api/drain';
const startOf = (name: string) => `supervision/api/hosts/${name}/maintenance`;
const START = /^POST supervision\/api\/hosts\/[^/]+\/maintenance$/;

const noAnswer = (): never => {
  throw new TypeError('fetch failed', { cause: { code: 'ECONNRESET' } });
};

let cluster: Cluster;
beforeEach(async () => {
  cluster = await startCluster();
});
afterEach(() => cluster.close());

const reasonOf = (name: string) => host(cluster.world, name).slurm!.reason;
const maintenanceOf = (name: string) => host(cluster.world, name).sup.maintenance;
const drainsSent = () => cluster.writes().filter((call) => call === DRAIN).length;
const startsSent = () => cluster.writes().filter((call) => START.test(call)).length;
/** The nodes that are drained, and those in maintenance. */
const out = (names: readonly string[]) => ({
  drained: names.filter((name) => host(cluster.world, name).slurm?.drain),
  inMaintenance: names.filter((name) => maintenanceOf(name) !== null),
});
/** Its text, without the end that says who started a maintenance, and when. */
const said = async () =>
  (await cluster.entries()).map(({ action, hosts, text }) => [action, fold(hosts), text]);

describe('the drain and the start of a plan', () => {
  it('drains the nodes, then puts them in maintenance, each at its time', async () => {
    const id = await cluster.plan(NODES);
    await cluster.run(50 * SECOND);
    expect(cluster.writes()).toEqual([]);
    await cluster.run(30 * SECOND);
    expect(out(NODES)).toEqual({ drained: NODES, inMaintenance: [] });
    expect(reasonOf('c001')).toBe('[bbui] PDU swap (plan p-1, alice)');
    expect(await cluster.row(id)).toMatchObject({
      state: 'scheduled',
      drainRan: true,
      drained: NODES,
      maintained: [],
      failed: [],
      step: null,
      work: new Map(),
      drainEnded: cluster.site.at - 10 * SECOND,
      slurmUntil: expect.any(Number) as number,
    });
    await cluster.run(4 * MINUTE);
    expect(out(NODES)).toEqual({ drained: NODES, inMaintenance: NODES });
    expect(maintenanceOf('c001')).toMatchObject({
      by: 'bbui',
      reason: 'PDU swap (plan p-1, alice)',
    });
    expect(await cluster.row(id)).toMatchObject({
      state: 'running',
      maintained: NODES,
      failed: [],
      step: null,
    });
    // Each once.
    expect([drainsSent(), startsSent()]).toEqual([1, 4]);
    expect(cluster.site.audits).toEqual([
      'AUDIT user="bbui" pack="bbui" action="plan.drain" hosts="c[001-004]" result="ok" job="" message="p-1"',
      'AUDIT user="bbui" pack="bbui" action="plan.maintenance" hosts="c[001-004]" result="ok" job="" message="p-1"',
    ]);
  });

  it('leaves what others hold, and writes the entries of the simulator', async () => {
    const hosts = [...NODES, 'c005', 'mg1', 'io01'];
    // 160 ms a node: the last one is still in the job when the drain is due.
    const busy = [...nodes(100, 200), 'c005'];
    /** What others do of the nodes before the drain, and while it is due. */
    const before = (world: World) => {
      drain(world, ['c002'], 'DIMM', 'jdoe');
      maintStart(world, ['c003', 'mg1'], 'Fan', 'jdoe');
    };
    const during = (world: World) => drain(world, busy, 'Kernel', 'jdoe');

    before(cluster.world);
    const id = await cluster.plan(hosts, { drainAt: CLUSTER_NOW + MINUTE });
    await cluster.run(40 * SECOND);
    during(cluster.world);
    await cluster.run(5 * MINUTE);

    const world = quietWorld();
    before(world);
    const plan = createPlan(world, planInput(CLUSTER_NOW, hosts, {}), 'alice');
    advance(world, CLUSTER_NOW + 40 * SECOND);
    during(world);
    advance(world, CLUSTER_NOW + 6 * MINUTE);

    const same = ({
      kind,
      hosts,
      action,
      text,
      by,
      plan,
    }: (typeof world.bbui.entries)[number]) => ({
      kind,
      hosts,
      action,
      text,
      by,
      plan,
    });
    const simulated = world.bbui.entries.filter(({ action }) => action !== 'created');
    expect((await cluster.entries()).map(same)).toEqual(simulated.reverse().map(same));
    expect(await said()).toEqual([
      [
        'drained',
        'c[001-005]',
        'PDU swap (plan p-1, alice). Already drained, left as it was: c002. ' +
          'Already in maintenance, left as it was: c003. ' +
          'Failed on c005: already in a running job.',
      ],
      [
        'Start maintenance',
        'c[001-005],mg1,io01',
        'PDU swap (plan p-1, alice). Already drained, left as it was: c002. ' +
          'Already in maintenance, left as they were: c003,mg1.',
      ],
    ]);
    const { drained, maintained, failed, state } = plan;
    expect(await cluster.row(id)).toMatchObject({ drained, maintained, failed, state });
    expect(reasonOf('c002')).toBe('[jdoe] DIMM');
    // A node that a step failed on goes no further.
    expect(maintenanceOf('c005')).toBeNull();
  });

  it('a Drain only plan starts with no maintenance and no entry', async () => {
    const id = await cluster.plan(NODES, { kind: 'drain' });
    await cluster.run(6 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'running', drained: NODES });
    expect((await said()).map(([action]) => action)).toEqual(['drained']);
    expect(startsSent()).toBe(0);
  });

  it('a start does not wait for the resume of a node that the plan did not drain', async () => {
    drain(cluster.world, ['c002'], 'DIMM', 'jdoe');
    const id = await cluster.plan(NODES);
    await cluster.run(4 * MINUTE + 20 * SECOND);
    expect(await cluster.row(id)).toMatchObject({ drained: ['c001', 'c003', 'c004'] });
    // 160 ms a node: c002 is back in service at once, and the job still runs when the start is due.
    resume(cluster.world, ['c002', ...nodes(10, 300)], 'jdoe');
    await cluster.run(40 * SECOND);
    const job = cluster.world.actions.find(({ action }) => action === 'resume');
    expect(job).toMatchObject({ state: 'running', results: { c002: { ok: true } } });
    expect(await cluster.row(id)).toMatchObject({
      state: 'running',
      step: null,
      maintained: NODES,
    });
  });

  it('a plan with no Slurm node drains nothing and still starts', async () => {
    const id = await cluster.plan(['mg1', 'io01']);
    await cluster.run(6 * MINUTE);
    expect(drainsSent()).toBe(0);
    expect(await cluster.row(id)).toMatchObject({
      state: 'running',
      drained: [],
      maintained: ['mg1', 'io01'],
    });
    expect((await said()).map(([action]) => action)).toEqual(['Start maintenance']);
  });

  it('a 409 of Supervision fails that node alone, and the packs are not asked again', async () => {
    const id = await cluster.plan(NODES);
    await cluster.run(4.5 * MINUTE);
    // Somebody is faster, between the list and the call.
    cluster.site.intercept = ({ method, path }) => {
      if (method === 'POST' && path === startOf('c002') && maintenanceOf('c002') === null) {
        maintStart(cluster.world, ['c002'], 'Fan', 'jdoe');
      }
    };
    await cluster.run(2 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({
      state: 'running',
      maintained: ['c001', 'c003', 'c004'],
      failed: ['c002'],
    });
    expect((await said()).at(-1)![2]).toMatch(
      /alice\)\. Failed on c002: the node is already in maintenance \(since \S+, by jdoe\)\.$/
    );
    expect(startsSent()).toBe(4);
    expect(maintenanceOf('c002')).toMatchObject({ by: 'jdoe' });
    expect(cluster.site.audits.at(-1)).toContain('message="p-1, 1 failed"');
  });

  it('a host that Supervision does not have fails alone', async () => {
    const id = await cluster.plan(NODES);
    await cluster.run(4.5 * MINUTE);
    cluster.site.intercept = ({ path }) => {
      if (path === startOf('c002')) {
        return Response.json({ error: 'c002 is not a supervised host' }, { status: 404 });
      }
    };
    await cluster.run(MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'running', failed: ['c002'] });
    expect((await said()).at(-1)![2]).toContain(
      'Failed on c002: the node is not a supervised host.'
    );
  });

  it('a job that starts meanwhile: its node fails, and the drain is sent again without it', async () => {
    const all = nodes(1, 200);
    const id = await cluster.plan(all);
    cluster.site.intercept = ({ path }) => {
      if (path === 'slurm/api/drain' && drainsSent() === 1) {
        drain(cluster.world, ['c050', 'c300'], 'DIMM', 'jdoe');
      }
    };
    await cluster.run(3 * MINUTE);
    const others = all.filter((name) => name !== 'c050');
    expect(await cluster.row(id)).toMatchObject({ drained: others, failed: ['c050'] });
    expect((await said())[0]![2]).toContain('Failed on c050: already in a running job.');
    expect(drainsSent()).toBe(2);
    expect(reasonOf('c050')).toBe('[jdoe] DIMM');
  });

  it('a job that came and went before the 409 was read: its node is looked at again', async () => {
    const id = await cluster.plan(NODES);
    let refusals = 0;
    cluster.site.intercept = ({ path }) => {
      if (path !== 'slurm/api/drain' || refusals++ > 0) return;
      drain(cluster.world, ['c002'], 'DIMM', 'jdoe');
      advance(cluster.world, cluster.site.at + SECOND);
      return Response.json({ error: 'Already in a running job: c002' }, { status: 409 });
    };
    await cluster.run(3 * MINUTE);
    // Sent at once, it would have lost what jdoe says of it, and come back at the end of the plan.
    expect(reasonOf('c002')).toBe('[jdoe] DIMM');
    expect(await cluster.row(id)).toMatchObject({ drained: ['c001', 'c003', 'c004'], failed: [] });
    expect((await said())[0]![2]).toContain('Already drained, left as it was: c002.');
  });

  it('asks Slurm three times at most in a tick', async () => {
    await cluster.plan(NODES);
    cluster.site.intercept = ({ path }) =>
      path === 'slurm/api/drain'
        ? Response.json({ error: 'Already in a running job' }, { status: 409 })
        : undefined;
    await cluster.run(MINUTE);
    expect(drainsSent()).toBe(3);
    cluster.site.intercept = () => {};
    await cluster.run(MINUTE);
    expect(out(NODES).drained).toEqual(NODES);
  });

  it('a set longer than 1000 characters goes in several jobs', async () => {
    const all = nodes(1, 384).filter((_, i) => i % 3 !== 2);
    expect(fold(all).length).toBeGreaterThan(1000);
    const id = await cluster.plan(all);
    await cluster.run(4 * MINUTE);
    const sets = cluster.site.calls
      .filter(({ path }) => path === 'slurm/api/drain')
      .map(({ body }) => (body as { hosts: string }).hosts);
    expect(sets).toHaveLength(2);
    for (const set of sets) expect(set.length).toBeLessThanOrEqual(1000);
    expect(sets.flatMap(expand).sort()).toEqual(all);
    expect(await cluster.row(id)).toMatchObject({ drained: all, failed: [] });
  });

  it('a drain that is due with the start goes first, and the start waits for its job', async () => {
    const all = nodes(1, 200);
    const at = cluster.site.at + MINUTE;
    await cluster.plan(all, { drainAt: at, startsAt: at });
    // 160 ms a node: 32 s.
    await cluster.run(MINUTE + 30 * SECOND);
    expect([drainsSent(), startsSent()]).toEqual([1, 0]);
    await cluster.run(MINUTE);
    expect([drainsSent(), startsSent()]).toEqual([1, 200]);
  });

  it('a drain whose job lasts 40 minutes, past the start: the start runs right after it', async () => {
    const id = await cluster.plan(NODES);
    let isOver = false;
    cluster.site.intercept = ({ path }) => {
      const [, job] = /^slurm\/api\/jobs\/(.+)$/.exec(path) ?? [];
      if (job === undefined || isOver) return;
      return Response.json({ job, state: 'running', started: 0, ended: null, results: {} });
    };
    await cluster.run(41 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'scheduled', drainRan: false });
    isOver = true;
    await cluster.run(MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'running', maintained: NODES });
    expect([drainsSent(), startsSent()]).toEqual([1, 4]);
  });
});

describe('a pack that does not answer', () => {
  it('Slurm silent for 16 minutes: the plan waits, and nothing was sent', async () => {
    const id = await cluster.plan(NODES);
    await cluster.run(30 * SECOND);
    cluster.played.silence('slurm');
    await cluster.run(15 * MINUTE + 30 * SECOND);
    expect(await cluster.row(id)).toMatchObject({ state: 'scheduled' });
    await cluster.run(10 * SECOND);
    expect(await cluster.row(id)).toMatchObject({ state: 'waiting', step: null, drainRan: false });
    expect(cluster.writes()).toEqual([]);
    expect(cluster.site.audits).toEqual([expect.stringContaining('action="plan.wait"')]);
  });

  it('Slurm silent for 10 minutes: the drain runs, once', async () => {
    const id = await cluster.plan(NODES);
    await cluster.run(30 * SECOND);
    const speak = cluster.played.silence('slurm');
    await cluster.run(10 * MINUTE);
    speak();
    await cluster.run(MINUTE);
    expect(await cluster.row(id)).toMatchObject({ drained: NODES });
    expect(drainsSent()).toBe(1);
  });

  it('Prometheus stopped for 16 minutes: the plan drains on time, and no claim ends', async () => {
    const id = await cluster.plan(NODES);
    await cluster.repository.write((rows) =>
      rows.addClaim({ hosts: ['io01'], by: 'jdoe', since: CLUSTER_NOW - 60 * MINUTE })
    );
    const { prometheus } = cluster.site;
    cluster.site.prometheus = () => Response.json({}, { status: 503 });
    await cluster.run(80 * SECOND);
    expect(await cluster.row(id)).toMatchObject({ drained: NODES });
    await cluster.run(16 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'running', maintained: NODES });
    expect(await cluster.repository.claims()).toHaveLength(1);
    cluster.site.prometheus = prometheus;
    await cluster.run(3 * MINUTE);
    expect(await cluster.repository.claims()).toEqual([]);
  });

  it('a start that 197 nodes took and 3 did not answer runs at 15 minutes', async () => {
    const all = nodes(1, 200);
    const deaf = ['c007', 'c100', 'c200'];
    const id = await cluster.plan(all);
    cluster.site.intercept = ({ path }) =>
      deaf.some((name) => path === startOf(name)) ? noAnswer() : undefined;
    await cluster.run(19 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'scheduled', step: { name: 'start' } });
    // 2 minutes at most after 15: the last calls may still come.
    await cluster.run(3 * MINUTE + 10 * SECOND);
    const row = await cluster.row(id);
    expect(row).toMatchObject({ state: 'running', failed: deaf, step: null, work: new Map() });
    expect(row.maintained).toHaveLength(197);
    expect((await said()).at(-1)![2]).toContain(
      'Failed on c[007,100,200]: Supervision did not answer.'
    );
    expect(out(all).inMaintenance).toHaveLength(197);
  }, 20_000);

  it('a drain in two jobs whose second got no answer closes at 15 minutes', async () => {
    const all = nodes(1, 384).filter((_, i) => i % 3 !== 2);
    const id = await cluster.plan(all);
    let second: string[] = [];
    let jobs = 0;
    cluster.site.intercept = ({ method, path, body }) => {
      if (method !== 'POST' || path !== 'slurm/api/drain' || ++jobs === 1) return;
      second = expand((body as { hosts: string }).hosts);
      noAnswer();
    };
    await cluster.run(15 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ drainRan: false, step: { name: 'drain' } });
    await cluster.run(3 * MINUTE + 30 * SECOND);
    const first = all.filter((name) => !second.includes(name));
    expect(second.length).toBeGreaterThan(0);
    expect(await cluster.row(id)).toMatchObject({
      drainRan: true,
      drained: first,
      failed: second,
      maintained: first,
    });
    expect((await said())[0]![2]).toContain('Slurm did not answer.');
  });

  it('a call that nobody could check: its nodes have failed, and the return looks at them', async () => {
    const all = nodes(1, 384).filter((_, i) => i % 3 !== 2);
    const id = await cluster.plan(all);
    let second: string[] = [];
    cluster.site.intercept = ({ method, path, body }) => {
      if (method !== 'POST' || path !== 'slurm/api/drain' || drainsSent() === 1) return;
      const { hosts, reason } = body as { hosts: string; reason: string };
      // Once the first job has ended, the pack takes this one, then nobody hears of it any more.
      if (cluster.world.actions[0]!.ended !== null) {
        second = expand(hosts);
        drain(cluster.world, second, reason, 'bbui');
        cluster.played.silence('slurm');
      }
      noAnswer();
    };
    await cluster.run(17 * MINUTE);
    expect(second.length).toBeGreaterThan(0);
    const row = await cluster.row(id);
    expect(row).toMatchObject({ drainRan: true, failed: second });
    expect(row.drained).toEqual(all);
  });

  it('a start whose only answers were lost does not wait before Supervision was read', async () => {
    const id = await cluster.plan(['io01', 'io02']);
    await cluster.run(4.5 * MINUTE);
    // Done, and nobody hears it. Then the pack goes silent.
    cluster.played.loseAnswer(startOf('io01'));
    cluster.played.loseAnswer(startOf('io02'));
    await cluster.run(30 * SECOND);
    const speak = cluster.played.silence('supervision');
    expect(out(['io01', 'io02']).inMaintenance).toEqual(['io01', 'io02']);
    await cluster.run(20 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'scheduled', step: { name: 'start' } });
    speak();
    await cluster.run(10 * SECOND);
    expect(await cluster.row(id)).toMatchObject({
      state: 'running',
      maintained: ['io01', 'io02'],
      failed: [],
    });
    expect(startsSent()).toBe(2);
  });

  it('a start that no node took waits once Supervision was read', async () => {
    const id = await cluster.plan(['io01', 'io02']);
    cluster.site.intercept = ({ method }) => (method === 'POST' ? noAnswer() : undefined);
    await cluster.run(20 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'scheduled', step: { name: 'start' } });
    await cluster.run(3 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({
      state: 'waiting',
      step: null,
      drainRan: true,
      failed: [],
      work: new Map(),
    });
  });

  it('a drain whose answer was lost is found again, and not sent twice', async () => {
    const all = nodes(1, 100);
    const id = await cluster.plan(all);
    cluster.played.loseAnswer('slurm/api/drain');
    await cluster.run(2 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ drained: all, failed: [], step: null });
    expect(drainsSent()).toBe(1);
  });

  it('nor is it sent twice when 50 jobs came after it', async () => {
    const id = await cluster.plan(NODES);
    cluster.played.loseAnswer('slurm/api/drain');
    await cluster.run(MINUTE);
    expect(drainsSent()).toBe(1);
    cluster.world.caps.actions = 200;
    for (const name of nodes(100, 60)) drain(cluster.world, [name], 'Kernel', 'jdoe');
    // The job of the plan has ended, and jdoe has brought a node back since.
    advance(cluster.world, cluster.site.at + SECOND);
    host(cluster.world, 'c002').slurm!.drain = false;
    await cluster.run(3 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ drained: NODES, failed: [] });
    expect(drainsSent()).toBe(1);
    expect(out(NODES).drained).toEqual(['c001', 'c003', 'c004']);
  });

  it.each([
    [
      'in Slurm itself',
      async () => {
        Object.assign(host(cluster.world, 'c002').slurm!, { drain: true, reason: '[root] DIMM' });
      },
      '[root] DIMM',
    ],
    [
      'with the pack',
      async () => {
        drain(cluster.world, ['c002'], 'DIMM', 'jdoe');
        await cluster.pass(2 * SECOND);
        advance(cluster.world, cluster.site.at);
      },
      '[jdoe] DIMM',
    ],
  ])('leaves a node drained %s while older jobs are looked for', async (_, take, reason) => {
    const id = await cluster.plan(NODES);
    // The first call never arrives.
    cluster.played.delay('slurm/api/drain');
    await cluster.run(MINUTE);
    cluster.world.caps.actions = 200;
    for (const name of nodes(100, 60)) drain(cluster.world, [name], 'Kernel', 'jdoe');
    const named: unknown[] = [];
    let isTaken = false;
    cluster.site.intercept = async ({ method, path, body }) => {
      if (`${method} ${path}` === 'POST slurm/api/drain') {
        named.push((body as { hosts: string }).hosts);
      }
      if (path !== 'slurm/api/jobs?host=c003' || isTaken) return;
      isTaken = true;
      await take();
    };
    await cluster.run(3 * MINUTE);
    expect(isTaken).toBe(true);
    expect(named).toEqual(['c[001,003-004]']);
    expect(reasonOf('c002')).toBe(reason);
    expect(await cluster.row(id)).toMatchObject({ drained: ['c001', 'c003', 'c004'], failed: [] });
    expect((await said())[0]![2]).toMatch(
      /^PDU swap \(plan p-1, alice\)\. Already drained.*, left as it was: c002\.$/
    );
  });

  it('one that the pack does while older jobs are looked for is followed, and fails nobody', async () => {
    const id = await cluster.plan(NODES);
    const run = cluster.played.delay('slurm/api/drain');
    await cluster.run(MINUTE);
    cluster.world.caps.actions = 200;
    for (const name of nodes(100, 60)) drain(cluster.world, [name], 'Kernel', 'jdoe');
    let lookedAt = 0;
    let isDone = false;
    cluster.site.intercept = async ({ path }) => {
      if (path === 'slurm/api/jobs?host=c003') lookedAt = cluster.site.at;
      // The first list after them, in the same tick.
      if (path !== 'slurm/api/jobs' || lookedAt !== cluster.site.at || isDone) return;
      isDone = true;
      await run();
    };
    await cluster.run(3 * MINUTE);
    expect([isDone, drainsSent()]).toEqual([true, 1]);
    expect(await cluster.row(id)).toMatchObject({ drained: NODES, failed: [] });
  });

  it('a job that ended with no result: its nodes are looked at, and the others sent again', async () => {
    const id = await cluster.plan(NODES);
    let ended: number | null = null;
    // It says nothing of its nodes: BBUI goes by what Slurm says of them, and c004 is not drained.
    cluster.site.intercept = ({ path }) => {
      if (!path.startsWith('slurm/api/jobs') || drainsSent() !== 1) return;
      const [asked] = cluster.world.actions;
      if (asked!.ended === null) return;
      if (ended === null) host(cluster.world, 'c004').slurm!.drain = false;
      ended = asked!.ended / 1000;
      const { id: job, by, reason } = asked!;
      const said = { job, action: 'drain', by, reason, hosts: 'c[001-004]', state: 'failed' };
      const cut = { ...said, message: 'The worker restarted', started: 0, ended, results: {} };
      return Response.json(path.includes(job) ? cut : { jobs: [cut] });
    };
    await cluster.run(3 * MINUTE);
    const sent = cluster.site.calls.filter(({ path }) => path === 'slurm/api/drain');
    expect(sent.map(({ body }) => (body as { hosts: string }).hosts)).toEqual([
      'c[001-004]',
      'c004',
    ]);
    expect(await cluster.row(id)).toMatchObject({ drained: NODES, failed: [], step: null });
  });

  it('a node that the job failed on has failed, with what the job says', async () => {
    const id = await cluster.plan(NODES);
    cluster.site.intercept = ({ path }) => {
      const [, job] = /^slurm\/api\/jobs\/(.+)$/.exec(path) ?? [];
      if (job === undefined) return;
      const results = Object.fromEntries(
        NODES.map((name) => [name, { ok: name !== 'c003', detail: `${name} said\nno` }])
      );
      const ended = cluster.site.at / 1000;
      return Response.json({ job, state: 'failed', message: 'x', started: 0, ended, results });
    };
    await cluster.run(2 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({
      drained: ['c001', 'c002', 'c004'],
      failed: ['c003'],
    });
    expect((await said())[0]![2]).toContain('Failed on c003: the node said no.');
  });
});

describe('a pack that the site does not have', () => {
  it('a site without Slurm: a maintenance starts at its time', async () => {
    cluster.played.remove('slurm');
    const id = await cluster.plan(NODES);
    await cluster.run(6 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({
      state: 'running',
      drained: [],
      maintained: NODES,
    });
    expect((await said()).map(([action]) => action)).toEqual(['Start maintenance']);
  });

  it('a site without Supervision: a Drain only plan drains and starts', async () => {
    cluster.played.remove('supervision');
    const id = await cluster.plan(NODES, { kind: 'drain' });
    await cluster.run(6 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'running', drained: NODES });
  });

  it.each([
    ['slurm', 'maintenance'],
    ['supervision', 'drain'],
  ] as const)('without %s, a restart opens no step before the second round', async (pack, kind) => {
    cluster.played.remove(pack);
    const at = cluster.site.at + 2 * MINUTE;
    const id = await cluster.plan(NODES, { kind, drainAt: at, startsAt: at });
    await cluster.run(MINUTE + 50 * SECOND);
    await cluster.restart();
    // The first round, then the ticks up to the second.
    await cluster.run(30 * SECOND);
    expect(await cluster.row(id)).toMatchObject({ drainRan: false, step: null });
    expect(cluster.writes()).toEqual([]);
    await cluster.run(MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'running' });
  });

  it('Slurm that goes once the plan has drained nodes in it is silent', async () => {
    const id = await cluster.plan(NODES);
    await cluster.run(2 * MINUTE);
    expect((await cluster.row(id)).drained).toEqual(NODES);
    cluster.played.remove('slurm');
    // It has never answered the new server, which takes it for not installed.
    await cluster.restart();
    await cluster.run(4 * MINUTE);
    expect(cluster.server().reads.pack('slurm')).toBe('absent');
    expect(startsSent()).toBe(0);
    await cluster.run(15 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'waiting', drained: NODES });
  });

  describe('Slurm that goes before the drain of a plan', () => {
    const DAY = 24 * 60 * MINUTE;
    const seenAt = (at: number) => cluster.repository.write((rows) => rows.setSlurmSeen(at));

    it('is silent when it has answered: the maintenance waits', async () => {
      const id = await cluster.plan(NODES, {
        drainAt: CLUSTER_NOW + 60 * MINUTE,
        startsAt: CLUSTER_NOW + 65 * MINUTE,
        endsAt: CLUSTER_NOW + 10 * DAY,
      });
      await cluster.run(MINUTE);
      const seen = await cluster.repository.slurmSeen();
      expect(seen).toBe(CLUSTER_NOW + 10 * SECOND);
      cluster.played.remove('slurm');
      cluster.site.at += 58 * MINUTE;
      await cluster.restart();
      await cluster.run(2 * MINUTE);
      expect(cluster.server().reads.pack('slurm')).toBe('absent');
      await cluster.run(14 * MINUTE);
      expect(await cluster.row(id)).toMatchObject({ state: 'scheduled', step: null });
      await cluster.run(10 * SECOND);
      expect(await cluster.row(id)).toMatchObject({ state: 'waiting', drainRan: false });
      expect(cluster.writes()).toEqual([]);
      const why =
        "Slurm's pack is not found, though it answered on 2026-12-28 09:00 UTC: put it back, or " +
        'wait until 2027-01-04 09:00 UTC if the site no longer has Slurm';
      expect(await said()).toEqual([
        ['not started', 'c[001-004]', `Not started: due at 2026-12-28 10:00 UTC, ${why}`],
      ]);

      // Start now: the plan waits again, until the site is taken to do without Slurm.
      const startNow = async () =>
        cluster.change(id, startedNow(await cluster.row(id), cluster.site.at));
      await startNow();
      await cluster.run(MINUTE);
      expect(await cluster.row(id)).toMatchObject({ state: 'scheduled', step: null });
      await cluster.run(15 * MINUTE);
      expect(await cluster.row(id)).toMatchObject({ state: 'waiting' });
      expect(cluster.writes()).toEqual([]);
      cluster.site.at = seen! + 7 * DAY;
      await startNow();
      await cluster.run(MINUTE);
      expect(await cluster.row(id)).toMatchObject({ state: 'running', maintained: NODES });
      expect(drainsSent()).toBe(0);
    });

    it('is not there when it answered 7 days ago: the maintenance starts', async () => {
      cluster.played.remove('slurm');
      await seenAt(CLUSTER_NOW - 7 * DAY);
      const id = await cluster.plan(NODES);
      await cluster.run(6 * MINUTE);
      expect(await cluster.row(id)).toMatchObject({ state: 'running', drained: [] });
    });

    /** A maintenance whose start is open as Slurm's pack goes and BBUI restarts. */
    async function openStart(): Promise<string> {
      const id = await cluster.plan(['mg1', 'io01']);
      cluster.site.intercept = ({ path }) => (path === startOf('io01') ? noAnswer() : undefined);
      await cluster.run(5 * MINUTE);
      expect((await cluster.row(id)).step).toMatchObject({ name: 'start' });
      cluster.played.remove('slurm');
      await cluster.restart();
      return id;
    }

    it('does not hold a start that is open already', async () => {
      const id = await openStart();
      await cluster.run(20 * MINUTE);
      expect(await cluster.row(id)).toMatchObject({
        state: 'running',
        step: null,
        maintained: ['mg1'],
        failed: ['io01'],
      });
    });

    it('does not hold the start that a person cancels', async () => {
      const id = await openStart();
      const { at } = cluster.site;
      const cancel = { cancelledAt: at, returning: true, returningAt: at };
      await cluster.change(id, { state: 'cancelled', ...cancel });
      await cluster.run(4 * MINUTE);
      expect(await cluster.row(id)).toMatchObject({ step: null, maintained: ['mg1'] });
    });
  });

  it('a Drain only plan does not run without Slurm: it had a node there', async () => {
    cluster.played.remove('slurm');
    const id = await cluster.plan(NODES, { kind: 'drain' });
    await cluster.run(6 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'scheduled', drainRan: false });
  });

  it('a pack that goes during the step that called it leaves the step open', async () => {
    const id = await cluster.plan(NODES);
    cluster.played.loseAnswer('slurm/api/drain');
    await cluster.run(MINUTE);
    expect((await cluster.row(id)).step).toMatchObject({ name: 'drain' });
    const putBack = cluster.played.remove('slurm');
    await cluster.restart();
    await cluster.run(20 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'scheduled', step: { name: 'drain' } });
    putBack();
    await cluster.run(MINUTE);
    expect(await cluster.row(id)).toMatchObject({ drained: NODES, failed: [], step: null });
    expect(drainsSent()).toBe(1);
  });
});

describe('the account of the worker', () => {
  it('a level too low is not the refusal of a node: the plan waits', async () => {
    const id = await cluster.plan(NODES);
    cluster.played.setLevel('viewer');
    await cluster.run(40 * SECOND);
    // Before anything is due.
    expect(cluster.server().packs.fault()?.why).toBe('bbui needs the operator level.');
    await cluster.run(15 * MINUTE + 40 * SECOND);
    expect(await cluster.row(id)).toMatchObject({ state: 'waiting', failed: [] });
    cluster.played.setLevel('operator');
    await cluster.run(30 * SECOND);
    expect(cluster.server().packs.fault()).toBeNull();
  });

  it('a level lost in the middle of a start is what the entry says', async () => {
    const all = nodes(1, 40);
    const id = await cluster.plan(all);
    let taken = 0;
    cluster.site.intercept = ({ method, path }) => {
      if (method === 'POST' && START.test(`POST ${path}`) && ++taken === 17) {
        cluster.played.setLevel('viewer');
      }
    };
    await cluster.run(21 * MINUTE);
    const row = await cluster.row(id);
    expect(row).toMatchObject({ state: 'running', maintained: all.slice(0, 16) });
    expect(row.failed).toEqual(all.slice(16));
    expect((await said()).at(-1)![2]).toMatch(/: bbui needs the operator level\.$/);
  });

  it('its password is in no line, no entry and no row', async () => {
    const id = await cluster.plan(NODES);
    cluster.played.loseAnswer('slurm/api/drain');
    await cluster.run(6 * MINUTE);
    const { lines, audits } = cluster.site;
    const all = JSON.stringify([lines, audits, await said(), await cluster.row(id)]);
    expect(all).not.toContain('bbui-pw');
    expect(all).not.toContain(btoa('bbui:bbui-pw'));
    // Nor is the reason in an audit line: it is free text.
    expect(audits.join()).not.toContain('PDU swap');
  });
});

describe('two plans that touch', () => {
  const END = CLUSTER_NOW + 10 * MINUTE;
  const EARLIER = { endsAt: END };
  const LATER = { drainAt: END, startsAt: END + 10 * MINUTE, endsAt: END + 120 * MINUTE };

  /** Whether the nodes of the first plan have been given back, by its last entry. */
  const isBack = async (id: string) =>
    (await cluster.entries()).some(({ plan, action }) => plan === id && action === 'ended');

  it.each([
    ['older', true],
    ['newer', false],
  ])(
    'one, %s, whose drain is due as the other ends waits for its return',
    async (_, isOlder) => {
      const ids = isOlder
        ? [await cluster.plan(NODES, LATER), await cluster.plan(NODES, EARLIER)].reverse()
        : [await cluster.plan(NODES, EARLIER), await cluster.plan(NODES, LATER)];
      const [first, second] = ids as [string, string];
      await cluster.run(9 * MINUTE);
      const speak = cluster.played.silence('supervision');
      // Longer than a drain may be late.
      await cluster.run(41 * MINUTE);
      expect(await cluster.row(first)).toMatchObject({ state: 'running', maintained: NODES });
      expect(await cluster.row(second)).toMatchObject({ state: 'scheduled', drainRan: false });
      expect([drainsSent(), startsSent()]).toEqual([1, 4]);
      speak();
      await cluster.run(2 * MINUTE);
      expect(await isBack(first)).toBe(true);
      expect(await cluster.row(second)).toMatchObject({ drainRan: true, drained: NODES });
      await cluster.run(MINUTE);
      expect(await cluster.row(second)).toMatchObject({ state: 'running', maintained: NODES });
    },
    20_000
  );

  it('after 20 minutes without BBUI, one waits for the other, which still has to end', async () => {
    const second = await cluster.plan(NODES, LATER);
    const first = await cluster.plan(NODES, EARLIER);
    await cluster.run(9 * MINUTE);
    const speak = cluster.played.silence('supervision');
    cluster.site.at += 21 * MINUTE;
    await cluster.restart();
    await cluster.run(5 * MINUTE);
    expect(await cluster.row(second)).toMatchObject({ state: 'scheduled', step: null });
    expect(drainsSent()).toBe(1);
    speak();
    await cluster.run(3 * MINUTE);
    expect(await cluster.row(first)).toMatchObject({ state: 'ended', held: [] });
    expect(await cluster.row(second)).toMatchObject({ drained: NODES, failed: [] });
  });

  it('or which never started, once its end has passed', async () => {
    const end = CLUSTER_NOW + 30 * MINUTE;
    const times = { drainAt: end, startsAt: end + 10 * MINUTE, endsAt: end + 120 * MINUTE };
    const second = await cluster.plan(NODES, times);
    const first = await cluster.plan(NODES, { endsAt: end });
    await cluster.run(4 * MINUTE);
    const speak = cluster.played.silence('supervision');
    await cluster.run(25 * MINUTE);
    expect(await cluster.row(first)).toMatchObject({ state: 'waiting', drained: NODES });
    speak();
    await cluster.run(MINUTE);
    expect(await cluster.row(first)).toMatchObject({ state: 'cancelled', returning: true });
    expect(await cluster.row(second)).toMatchObject({ drainRan: false, step: null });
    await cluster.run(2 * MINUTE);
    expect(await cluster.row(first)).toMatchObject({ returning: false, held: [] });
    expect(await cluster.row(second)).toMatchObject({ drained: NODES });
    expect(reasonOf('c001')).toBe('[bbui] PDU swap (plan p-1, alice)');
  });

  it('it has 15 minutes from there', async () => {
    const first = await cluster.plan(NODES, EARLIER);
    const second = await cluster.plan(NODES, LATER);
    await cluster.run(9 * MINUTE);
    const speak = cluster.played.silence('supervision');
    await cluster.run(41 * MINUTE);
    speak();
    while (!(await isBack(first))) await cluster.run(10 * SECOND);
    cluster.played.silence('slurm');
    await cluster.run(15 * MINUTE);
    expect(await cluster.row(second)).toMatchObject({ state: 'scheduled' });
    await cluster.run(10 * SECOND);
    expect(await cluster.row(second)).toMatchObject({ state: 'waiting', drainRan: false });
  });
});

describe('two plans, two servers, and a cancel', () => {
  it('a plan waits for the one that returns with one of its nodes', async () => {
    const first = await cluster.plan(NODES);
    await cluster.run(2 * MINUTE);
    // Cancelled after its drain, and planned again at once.
    const { at } = cluster.site;
    await cluster.change(first, {
      state: 'cancelled',
      cancelledAt: at,
      returning: true,
      returningAt: at,
    });
    const second = await cluster.plan(['c004', 'c005'], { drainAt: at });
    cluster.site.intercept = ({ path }) => (path === 'slurm/api/resume' ? noAnswer() : undefined);
    await cluster.run(20 * MINUTE);
    expect(await cluster.row(second)).toMatchObject({ drainRan: false, step: null });
    expect(drainsSent()).toBe(1);
    // The first one brings them back.
    cluster.site.intercept = () => {};
    await cluster.run(4 * MINUTE);
    expect(await cluster.row(first)).toMatchObject({ returning: false, held: [] });
    expect(await cluster.row(second)).toMatchObject({ drained: ['c004', 'c005'] });
    expect(reasonOf('c004')).toBe('[bbui] PDU swap (plan p-2, alice)');
  });

  it('nor does it take the nodes of a plan whose end is due', async () => {
    const first = await cluster.plan(NODES, { endsAt: cluster.site.at + 10 * MINUTE });
    const at = cluster.site.at + 10 * MINUTE;
    const second = await cluster.plan(NODES, {
      drainAt: at,
      startsAt: at + MINUTE,
      endsAt: at + 30 * MINUTE,
    });
    const other = await cluster.plan(['c005'], { drainAt: at });
    cluster.site.intercept = ({ path }) => (/hosts\/c00[1-4]$/.test(path) ? noAnswer() : undefined);
    await cluster.run(12 * MINUTE);
    expect(await cluster.row(first)).toMatchObject({ state: 'running' });
    expect(await cluster.row(second)).toMatchObject({ drainRan: false });
    expect(await cluster.row(other)).toMatchObject({ drained: ['c005'] });
  });

  it('a resume that has just ended: the drain waits for a later read of Slurm', async () => {
    const id = await cluster.plan(NODES);
    await cluster.run(50 * SECOND);
    // The list that the pack gives is from before it.
    const listed = cluster.world.packs.slurm.asOf;
    drain(cluster.world, ['c002'], 'DIMM', 'jdoe');
    advance(cluster.world, cluster.site.at + SECOND);
    let old = true;
    cluster.site.intercept = ({ path }) => {
      if (path !== 'slurm/api/hosts' || !old) return;
      const hosts = NODES.map((name) => ({ host: name, slurm_state: 'idle', reason: '' }));
      return Response.json({ hosts, as_of: listed / 1000, error: null, refresh: 30 });
    };
    await cluster.run(20 * SECOND);
    expect(drainsSent()).toBe(0);
    old = false;
    await cluster.run(MINUTE);
    expect(await cluster.row(id)).toMatchObject({ drained: ['c001', 'c003', 'c004'] });
    expect(reasonOf('c002')).toBe('[jdoe] DIMM');
  });

  it('a server that was frozen asks nothing of the packs before it has the lease again', async () => {
    const id = await cluster.plan(NODES);
    await cluster.run(50 * SECOND);
    let isFrozen = false;
    let writes = 0;
    cluster.site.written = () => {
      // The first write of this tick is the heartbeat, the second one opens the step.
      if (isFrozen || cluster.site.at < CLUSTER_NOW + MINUTE) return;
      if (++writes === 2) {
        isFrozen = true;
        cluster.site.at += 31 * SECOND;
      }
    };
    await cluster.run(10 * SECOND);
    expect(isFrozen).toBe(true);
    expect((await cluster.row(id)).step).toMatchObject({ name: 'drain' });
    expect(cluster.writes()).toEqual([]);
    await cluster.run(30 * SECOND);
    expect(await cluster.row(id)).toMatchObject({ drained: NODES, step: null });
    expect(drainsSent()).toBe(1);
  });

  it('a server that loses the lease during a call writes nothing afterwards', async () => {
    const id = await cluster.plan(NODES);
    await cluster.run(50 * SECOND);
    const { repository, site } = cluster;
    const other = createLease({ repository, holder: 'another', now: () => site.at });
    let taken: Promise<boolean> | null = null;
    site.intercept = ({ path }) => {
      if (path !== 'slurm/api/drain') return;
      site.at += 61 * SECOND;
      taken = other.hold();
    };
    const error = await cluster.run(10 * SECOND).then(
      () => null,
      (reason: unknown) => reason
    );
    expect(await taken).toBe(true);
    expect(error).toMatchObject({ name: 'LeaseLost' });
    expect(await cluster.row(id)).toMatchObject({ step: { name: 'drain' }, work: new Map() });
    expect(await cluster.entries()).toEqual([]);
  });

  it('a cancel during the start stops the calls that are left', async () => {
    const all = nodes(1, 40);
    const id = await cluster.plan(all, { kind: 'update' });
    let calls = 0;
    let cancelled = Promise.resolve();
    cluster.site.intercept = ({ method, path }) => {
      if (method !== 'POST' || !START.test(`POST ${path}`) || ++calls !== 16) return;
      const { at } = cluster.site;
      const cancel = { state: 'cancelled', cancelledAt: at, returning: true, returningAt: at };
      cancelled = cluster.change(id, cancel as Parameters<Cluster['change']>[1]);
    };
    await cluster.run(5 * MINUTE);
    await cancelled;
    await cluster.run(10 * SECOND);
    expect(calls).toBeGreaterThanOrEqual(16);
    expect(calls).toBeLessThanOrEqual(24);
    const taken = all.slice(0, calls);
    expect(out(all).inMaintenance).toEqual(taken);
    expect(await cluster.row(id)).toMatchObject({
      state: 'cancelled',
      returning: true,
      step: null,
      maintained: taken,
      failed: [],
    });
    expect((await said()).at(-1)!.slice(0, 2)).toEqual(['Start maintenance', fold(taken)]);
  });

  it('a cancel during the drain waits for the job, and says what it drained', async () => {
    const all = nodes(1, 100);
    const id = await cluster.plan(all);
    await cluster.run(MINUTE);
    expect(drainsSent()).toBe(1);
    const { at } = cluster.site;
    const cancel = { cancelledAt: at, returning: true, returningAt: at };
    await cluster.change(id, { state: 'cancelled', ...cancel });
    await cluster.run(10 * SECOND);
    expect(await cluster.row(id)).toMatchObject({ step: { name: 'drain' }, drained: [] });
    await cluster.run(MINUTE);
    expect(await cluster.row(id)).toMatchObject({
      state: 'cancelled',
      step: null,
      drained: all,
    });
    expect(startsSent()).toBe(0);
  });

  it('a server that starts during a step goes on from what the packs say', async () => {
    const all = nodes(1, 40);
    const id = await cluster.plan(all);
    await cluster.run(4.5 * MINUTE);
    let calls = 0;
    // It stops after 16 calls, the last 8 of them with no answer.
    cluster.site.intercept = ({ method, path }) => {
      if (method !== 'POST' || !START.test(`POST ${path}`)) return;
      if (++calls > 16) noAnswer();
    };
    await cluster.run(30 * SECOND);
    expect(out(all).inMaintenance).toHaveLength(16);
    await cluster.restart();
    // Meanwhile a person has ended two, one of them for a maintenance of theirs, and taken another.
    maintStop(cluster.world, ['c001', 'c002'], 'Mine', 'jdoe');
    maintStart(cluster.world, ['c001', 'c040'], 'Mine', 'jdoe');
    cluster.site.intercept = () => {};
    cluster.site.calls.length = 0;
    await cluster.run(3 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({
      state: 'running',
      maintained: all.slice(1, 39),
      failed: [],
    });
    // c002 goes back in maintenance: nothing says that the first server had put it there. It is the
    // plan's then, which brings it back.
    expect(startsSent()).toBe(24);
    expect(maintenanceOf('c002')).toMatchObject({ by: 'bbui' });
    expect((await said()).at(-1)![2]).toContain(
      'Already in maintenance, left as they were: c[001,040].'
    );
  });
});

describe('a call that the pack does late', () => {
  const cancel = async (id: string) => {
    const { at } = cluster.site;
    const changes = { cancelledAt: at, returning: true, returningAt: at };
    await cluster.change(id, { state: 'cancelled', ...changes });
  };

  it('a drain refused for the own job of the plan follows that job', async () => {
    const all = nodes(1, 100);
    const id = await cluster.plan(all);
    const run = cluster.played.delay('slurm/api/drain');
    cluster.site.intercept = async ({ path }) => {
      if (path === 'slurm/api/drain' && drainsSent() === 2) await run();
    };
    await cluster.run(5 * MINUTE);
    expect(drainsSent()).toBe(2);
    expect(await cluster.row(id)).toMatchObject({ drained: all, failed: [], step: null });
  });

  it('so does a drain that opens while a late job of the plan runs', async () => {
    const all = nodes(1, 200);
    const id = await cluster.plan(all);
    await cluster.run(40 * SECOND);
    drain(cluster.world, all, 'PDU swap (plan p-1, alice)', 'bbui');
    await cluster.run(20 * SECOND);
    const { id: job } = cluster.world.actions[0]!;
    // Saved, for a server that takes over.
    const row = await cluster.row(id);
    expect(row).toMatchObject({ step: { name: 'drain' }, drainRan: false, failed: [] });
    expect(row.work.get('c100')).toEqual({ job, note: null });
    await cluster.restart();
    await cluster.run(MINUTE);
    expect(await cluster.row(id)).toMatchObject({ drained: all, failed: [], step: null });
    expect(drainsSent()).toBe(0);
  });

  it('a start refused for the own maintenance of the plan takes its node', async () => {
    const id = await cluster.plan(NODES);
    const run = cluster.played.delay(startOf('c002'));
    const sentTo = () => cluster.writes().filter((call) => call === `POST ${startOf('c002')}`);
    cluster.site.intercept = async ({ method, path }) => {
      // Between the last read of the node and the second call.
      if (method === 'POST' && path === startOf('c002') && sentTo().length === 2) await run();
    };
    await cluster.run(10 * MINUTE);
    expect(sentTo()).toHaveLength(2);
    expect(await cluster.row(id)).toMatchObject({
      state: 'running',
      maintained: NODES,
      failed: [],
      step: null,
    });
    expect((await said()).at(-1)![2]).toBe('PDU swap (plan p-1, alice)');
  });

  it('a start cancelled meanwhile waits for it, and the plan knows its node', async () => {
    const id = await cluster.plan(['io01']);
    await cluster.run(4.5 * MINUTE);
    const run = cluster.played.delay(startOf('io01'));
    await cluster.run(30 * SECOND);
    expect(startsSent()).toBe(1);
    await cancel(id);
    await cluster.run(MINUTE);
    expect((await cluster.row(id)).step).toMatchObject({ name: 'start' });
    await run();
    await cluster.run(10 * SECOND);
    expect(await cluster.row(id)).toMatchObject({
      state: 'cancelled',
      maintained: ['io01'],
      step: null,
    });
  });

  it('so does a drain', async () => {
    const id = await cluster.plan(NODES);
    const run = cluster.played.delay('slurm/api/drain');
    await cluster.run(MINUTE);
    await cancel(id);
    await cluster.run(MINUTE);
    await run();
    await cluster.run(20 * SECOND);
    expect(await cluster.row(id)).toMatchObject({ drained: NODES, step: null });
  });

  it('a cancelled step whose call never came closes 2 minutes later', async () => {
    const id = await cluster.plan(['io01']);
    await cluster.run(4.5 * MINUTE);
    cluster.played.delay(startOf('io01'));
    await cluster.run(30 * SECOND);
    await cancel(id);
    await cluster.run(110 * SECOND);
    expect((await cluster.row(id)).step).toMatchObject({ name: 'start' });
    await cluster.run(20 * SECOND);
    expect(await cluster.row(id)).toMatchObject({ maintained: [], failed: [], step: null });
  });

  it('a plan does not wait for a person before that time either', async () => {
    const id = await cluster.plan(['io01']);
    let run = () => Promise.resolve();
    let sentAt = 0;
    cluster.site.intercept = ({ method, path }) => {
      if (method !== 'POST' || path !== startOf('io01')) return;
      run = cluster.played.delay(path);
      sentAt = cluster.site.at;
    };
    const lateAt = CLUSTER_NOW + 20 * MINUTE;
    await cluster.run(lateAt - cluster.site.at);
    expect(sentAt).toBeGreaterThan(lateAt - 2 * MINUTE);
    await cluster.run(30 * SECOND);
    expect(await cluster.row(id)).toMatchObject({ state: 'scheduled', step: { name: 'start' } });
    await run();
    await cluster.run(10 * SECOND);
    expect(await cluster.row(id)).toMatchObject({ state: 'running', maintained: ['io01'] });
  });

  it('a call that never arrived is sent again, whatever the jobs of others', async () => {
    const id = await cluster.plan(NODES);
    cluster.played.delay('slurm/api/drain');
    await cluster.run(MINUTE);
    cluster.world.caps.actions = 200;
    for (const name of nodes(100, 60)) drain(cluster.world, [name], 'Kernel', 'jdoe');
    await cluster.run(3 * MINUTE);
    expect(drainsSent()).toBe(2);
    expect(await cluster.row(id)).toMatchObject({ drained: NODES, failed: [] });
  });
});

describe('a running job of Slurm whose node set cannot be read', () => {
  const unread = () => ({
    job: 'j9',
    action: 'drain',
    by: 'jdoe',
    reason: 'DIMM',
    hosts: 'c[001',
    state: 'running',
    started: cluster.site.at / 1000,
    ended: null,
    results: {},
  });
  const listsIt = ({ path }: { path: string }) =>
    path === 'slurm/api/jobs' ? Response.json({ jobs: [unread()] }) : undefined;

  it('the drain waits for its end, and no node has failed', async () => {
    const id = await cluster.plan(NODES);
    cluster.site.intercept = listsIt;
    await cluster.run(10 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ drainRan: false, step: null, failed: [] });
    expect(cluster.writes()).toEqual([]);
    cluster.site.intercept = () => {};
    await cluster.run(MINUTE);
    expect(await cluster.row(id)).toMatchObject({ drained: NODES, failed: [] });
  });

  it('for 15 minutes: the plan is then left to a person', async () => {
    const id = await cluster.plan(NODES);
    cluster.site.intercept = listsIt;
    await cluster.run(17 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'waiting', failed: [] });
    expect(cluster.writes()).toEqual([]);
  });

  it('nor does one that starts before the call fail them', async () => {
    const id = await cluster.plan(NODES);
    cluster.site.intercept = (call) => {
      if (drainsSent() === 0) return;
      if (call.path !== 'slurm/api/drain') return listsIt(call);
      return Response.json({ error: 'Already in a running job: c001' }, { status: 409 });
    };
    await cluster.run(5 * MINUTE);
    expect(drainsSent()).toBe(1);
    expect(await cluster.row(id)).toMatchObject({ step: { name: 'drain' }, failed: [] });
    cluster.site.intercept = () => {};
    await cluster.run(MINUTE);
    expect(await cluster.row(id)).toMatchObject({ drained: NODES, failed: [] });
  });

  it('a job of the plan is followed all the same, and a start does not wait', async () => {
    const all = nodes(1, 200);
    const id = await cluster.plan(all);
    await cluster.run(MINUTE);
    expect(await cluster.row(id)).toMatchObject({ step: { name: 'drain' } });
    cluster.site.intercept = listsIt;
    await cluster.run(MINUTE);
    expect(await cluster.row(id)).toMatchObject({ drained: all, failed: [], step: null });
    await cluster.run(4 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'running', maintained: all });
  });
});

describe('the time a step takes', () => {
  it('asks for the jobs of a node only when the list may lack them', async () => {
    cluster.world.caps.actions = 200;
    for (const name of nodes(100, 60)) drain(cluster.world, [name], 'Kernel', 'jdoe');
    const id = await cluster.plan(NODES, { drainAt: CLUSTER_NOW + 10 * MINUTE });
    await cluster.run(9 * MINUTE);
    cluster.played.delay('slurm/api/drain');
    const readAt: number[] = [];
    cluster.site.intercept = ({ path }) => {
      if (path === 'slurm/api/hosts') readAt.push(cluster.site.at);
    };
    await cluster.run(5 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ drained: NODES });
    // With no such question, what a tick has read is not read again.
    expect(new Set(readAt).size).toBe(readAt.length);
    // Each round asks about the first node, for the level of the account.
    const asked = cluster.site.calls.map(({ path }) => path);
    expect(asked.filter((path) => /^slurm\/api\/jobs\?host=c00[234]$/.test(path))).toEqual([]);
  });

  it('looks for older jobs a minute a tick, and stops with the server', async () => {
    const id = await cluster.plan(nodes(1, 90));
    cluster.played.delay('slurm/api/drain');
    await cluster.run(MINUTE);
    cluster.world.caps.actions = 200;
    for (const name of nodes(100, 60)) drain(cluster.world, [name], 'Kernel', 'jdoe');
    const asked = () =>
      cluster.site.calls.filter(({ path }) =>
        /^slurm\/api\/jobs\?host=c0(0[2-9]|[1-9])/.test(path)
      );
    cluster.site.intercept = async ({ path }) => {
      if (/\?host=c0(08|16|24|32|40|48)$/.test(path)) await cluster.pass(25 * SECOND);
    };
    await cluster.run(2 * MINUTE);
    // Three groups, and the next ones at the next tick, from there.
    expect(asked()).toHaveLength(23);
    cluster.site.intercept = ({ path }) => {
      if (path === 'slurm/api/jobs?host=c032') cluster.server().stop.abort();
    };
    await cluster.run(10 * SECOND);
    expect(asked()).toHaveLength(31);
    expect(await cluster.row(id)).toMatchObject({ step: { name: 'drain' } });
  });

  it('a machine that sleeps during a start goes no further once the end has passed', async () => {
    const all = nodes(1, 40);
    const id = await cluster.plan(all);
    cluster.site.intercept = async ({ path }) => {
      if (path === startOf('c008')) await cluster.pass(120 * MINUTE);
    };
    await cluster.run(5 * MINUTE);
    expect(startsSent()).toBe(8);
    cluster.site.intercept = () => {};
    await cluster.run(10 * SECOND);
    expect(startsSent()).toBe(8);
    expect(await cluster.row(id)).toMatchObject({ state: 'running', maintained: all.slice(0, 8) });
  });

  it('nor once the start is 15 minutes late', async () => {
    const all = nodes(1, 40);
    const id = await cluster.plan(all);
    cluster.site.intercept = async ({ path }) => {
      if (path === startOf('c008')) await cluster.pass(16 * MINUTE);
    };
    await cluster.run(5 * MINUTE);
    expect(startsSent()).toBe(8);
    expect(await cluster.row(id)).toMatchObject({
      state: 'running',
      maintained: all.slice(0, 8),
      failed: all.slice(8),
    });
    expect((await said()).at(-1)![2]).toContain('Failed on c[009-040]: not asked in time.');
  });

  it('nor between two calls, seconds after the 15 minutes', async () => {
    const all = nodes(1, 40);
    const id = await cluster.plan(all);
    await cluster.run(4.5 * MINUTE);
    const speak = cluster.played.silence('supervision');
    await cluster.run(15 * MINUTE + 10 * SECOND);
    speak();
    cluster.site.intercept = async ({ path }) => {
      if (path === startOf('c008')) await cluster.pass(20 * SECOND);
    };
    await cluster.run(10 * SECOND);
    expect(startsSent()).toBe(8);
    expect(await cluster.row(id)).toMatchObject({ state: 'running', failed: all.slice(8) });
  });

  it('a long start goes on at the next tick after a minute', async () => {
    const all = nodes(1, 48);
    const id = await cluster.plan(all);
    cluster.site.intercept = async ({ path }) => {
      if (START.test(`POST ${path}`) && startsSent() % 8 === 0) await cluster.pass(25 * SECOND);
    };
    await cluster.run(5 * MINUTE);
    expect(startsSent()).toBe(24);
    await cluster.run(10 * SECOND);
    expect(startsSent()).toBe(48);
    expect(await cluster.row(id)).toMatchObject({ state: 'running', maintained: all });
  });

  it('a start stops for the tick at the second call with no answer in a group', async () => {
    await cluster.plan(nodes(1, 40));
    cluster.site.intercept = ({ path }) =>
      [startOf('c001'), startOf('c002')].includes(path) ? noAnswer() : undefined;
    await cluster.run(5 * MINUTE);
    expect(startsSent()).toBe(8);
    await cluster.run(10 * SECOND);
    expect(startsSent()).toBe(40);
  });

  it('a start reads again only the nodes it has not settled', async () => {
    const all = nodes(1, 40);
    await cluster.plan(all);
    cluster.site.intercept = ({ path }) => (path === startOf('c040') ? noAnswer() : undefined);
    await cluster.run(5 * MINUTE);
    expect(startsSent()).toBe(40);
    cluster.site.calls.length = 0;
    await cluster.run(MINUTE);
    const read = cluster.site.calls
      .map(({ path }) => /^supervision\/api\/hosts\/([^/]+)$/.exec(path)?.[1])
      .filter((name) => name !== undefined);
    // The question of each round, on the first host of the pack.
    expect(new Set(read).size).toBeLessThanOrEqual(1);
  });

  it('a clock set back during a step closes nothing, and calls nobody', async () => {
    const id = await cluster.plan(['io01', 'io02']);
    cluster.site.intercept = ({ path }) => (path === startOf('io02') ? noAnswer() : undefined);
    await cluster.run(5 * MINUTE);
    cluster.site.at -= 60 * MINUTE;
    cluster.site.intercept = () => {};
    await cluster.server().lease.hold();
    await cluster.run(10 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'scheduled', step: { name: 'start' } });
    expect(startsSent()).toBe(2);
    cluster.site.at += 50 * MINUTE;
    await cluster.run(MINUTE);
    expect(await cluster.row(id)).toMatchObject({
      state: 'running',
      maintained: ['io01', 'io02'],
      failed: [],
    });
  });
});

describe('what a step says', () => {
  it('a set refused for one node that left Slurm goes again without it', async () => {
    const id = await cluster.plan(NODES);
    cluster.site.intercept = ({ path }) => {
      if (path === 'slurm/api/drain') host(cluster.world, 'c002').slurm = null;
    };
    await cluster.run(3 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ drained: ['c001', 'c003', 'c004'], failed: [] });
    await cluster.run(3 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'running', maintained: NODES });
  });

  it('a set refused again after a new read of Slurm has failed', async () => {
    const id = await cluster.plan(NODES);
    cluster.site.intercept = ({ path }) =>
      path === 'slurm/api/drain'
        ? Response.json({ error: 'A reason is needed' }, { status: 400 })
        : undefined;
    await cluster.run(3 * MINUTE);
    expect(drainsSent()).toBe(2);
    expect(await cluster.row(id)).toMatchObject({ drained: [], failed: NODES, step: null });
    // The start has nothing left to do, and nothing to say.
    await cluster.run(4 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'running', maintained: [] });
    expect(await said()).toEqual([
      [
        'failed',
        'c[001-004]',
        'PDU swap (plan p-1, alice). Failed on c[001-004]: A reason is needed.',
      ],
    ]);
  });

  it('a start that failed on every node is no maintenance started', async () => {
    const id = await cluster.plan(NODES);
    cluster.site.intercept = ({ method, path }) =>
      START.test(`${method} ${path}`)
        ? Response.json({ error: 'No room' }, { status: 400 })
        : undefined;
    await cluster.run(6 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({
      state: 'running',
      maintained: [],
      failed: NODES,
    });
    expect(await said()).toEqual([
      ['drained', 'c[001-004]', 'PDU swap (plan p-1, alice)'],
      ['failed', 'c[001-004]', 'PDU swap (plan p-1, alice). Failed on c[001-004]: No room.'],
    ]);
  });

  it.each([
    [
      'a call',
      (error: string) => {
        cluster.site.intercept = ({ path }) =>
          path === startOf('c001') ? Response.json({ error }, { status: 400 }) : undefined;
      },
    ],
    [
      'a job',
      (detail: string) => {
        cluster.site.intercept = ({ path }) => {
          const [, job] = /^slurm\/api\/jobs\/(.+)$/.exec(path) ?? [];
          if (job === undefined) return;
          const results = Object.fromEntries(
            NODES.map((name) => [name, { ok: name !== 'c001', detail }])
          );
          const ended = cluster.site.at / 1000;
          return Response.json({ job, state: 'failed', message: 'x', started: 0, ended, results });
        };
      },
    ],
  ])('a null character in what a pack says of %s stops nothing', async (_, answer) => {
    // PostgreSQL takes no text that holds one.
    const { write } = cluster.repository;
    const check = (written: unknown) => {
      if (JSON.stringify(written).includes('\\u0000')) throw new Error('invalid byte sequence');
    };
    cluster.repository.write = (work) =>
      write((rows) =>
        work({
          ...rows,
          addEntry: (entry) => (check(entry), rows.addEntry(entry)),
          savePlan: (plan) => (check([...plan.work]), rows.savePlan(plan)),
          setWork: (id, work) => (check([...work]), rows.setWork(id, work)),
        })
      );
    const id = await cluster.plan(NODES);
    answer('c001:\tbad\0\nthing \u001b[31mhere\u2028');
    await cluster.run(7 * MINUTE);
    expect(cluster.site.lines).toEqual([]);
    expect(await cluster.row(id)).toMatchObject({ state: 'running', failed: ['c001'] });
    const texts = (await said()).map(([, , text]) => text);
    expect(texts).toContain(
      'PDU swap (plan p-1, alice). Failed on c001: the node: bad thing [31mhere.'
    );
  });

  it('long reasons are cut, and so is an entry that has many', async () => {
    const all = nodes(1, 6);
    await cluster.plan(all);
    cluster.site.intercept = ({ method, path }) => {
      const name = all.find((one) => method === 'POST' && path === startOf(one));
      if (name === undefined) return;
      const error = `${name} has fault ${name.at(-1)}: ${'x'.repeat(5000)}`;
      return Response.json({ error }, { status: 400 });
    };
    await cluster.run(4.9 * MINUTE);
    // What the store keeps of each node, while the step is open.
    const notes: string[] = [];
    const { write } = cluster.repository;
    cluster.repository.write = (work) =>
      write((rows) =>
        work({
          ...rows,
          setWork: (id, work) => {
            for (const { note } of work.values()) if (note !== null) notes.push(note);
            return rows.setWork(id, work);
          },
        })
      );
    await cluster.run(MINUTE);
    expect(notes).toHaveLength(6);
    for (const note of notes) expect(note).toMatch(/^the node has fault \d: x+…$/);
    expect(Math.max(...notes.map(({ length }) => length))).toBeLessThanOrEqual(200);
    const { text } = (await cluster.entries()).at(-1)!;
    expect(text).toHaveLength(1000);
    expect(text).toMatch(/…$/);
    for (const number of [1, 2, 3, 4])
      expect(text).toContain(`Failed on c00${number}: the node has`);
  });

  it('one line for the nodes that failed for the same reason, and five lines at most', async () => {
    const all = nodes(1, 16);
    await cluster.plan(all);
    cluster.site.intercept = ({ path }) => {
      const [, name = ''] = /^supervision\/api\/hosts\/([^/]+)\/maintenance$/.exec(path) ?? [];
      const number = Number(name.slice(1));
      if (number < 9) return;
      const why = number < 11 ? 'is not a supervised host' : `has fault ${number}`;
      return Response.json({ error: `${name} ${why}` }, { status: 404 });
    };
    await cluster.run(6 * MINUTE);
    const { text } = (await cluster.entries()).at(-1)!;
    expect(text.split('Failed on ').slice(1)).toEqual([
      'c[009-010]: the node is not a supervised host. ',
      'c011: the node has fault 11. ',
      'c012: the node has fault 12. ',
      'c013: the node has fault 13. ',
      'c014: the node has fault 14. ',
      "c[015-016]: other errors, in the pack's log.",
    ]);
  });

  it('a job cut after 15 minutes: the nodes it did are drained, the others have failed', async () => {
    const id = await cluster.plan(NODES);
    let ended: number | null = null;
    cluster.site.intercept = ({ path }) => {
      if (!path.startsWith('slurm/api/jobs') || drainsSent() !== 1) return;
      const [asked] = cluster.world.actions;
      const { id: job, by, reason } = asked!;
      const said = { job, action: 'drain', by, reason, hosts: 'c[001-004]', started: 0 };
      if (cluster.site.at >= CLUSTER_NOW + 17 * MINUTE) {
        if (ended === null) host(cluster.world, 'c004').slurm!.drain = false;
        ended ??= cluster.site.at / 1000;
      }
      const state = ended === null ? 'running' : 'failed';
      const now = { ...said, message: '', state, ended, results: {} };
      return Response.json(path.includes(job) ? now : { jobs: [now] });
    };
    await cluster.run(19 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({
      drained: ['c001', 'c002', 'c003'],
      failed: ['c004'],
    });
    expect((await said())[0]![2]).toContain('Failed on c004: its job ended with no result.');
    expect(drainsSent()).toBe(1);
  });

  it('a step that waits for a pack for 15 minutes has one line in the log', async () => {
    const id = await cluster.plan(NODES);
    cluster.played.loseAnswer('slurm/api/drain');
    await cluster.run(MINUTE);
    const speak = cluster.played.silence('slurm');
    const lines = () => cluster.site.lines.filter((line) => line.includes(id));
    await cluster.run(15 * MINUTE);
    expect(lines()).toEqual([]);
    await cluster.run(20 * MINUTE);
    expect(lines()).toEqual([
      'the drain of plan p-1 has waited for Slurm for 15 minutes: Slurm did not answer',
    ]);
    speak();
    await cluster.run(MINUTE);
    expect(await cluster.row(id)).toMatchObject({ drained: NODES });
  });

  it('so has one that waits for what Supervision says of a node', async () => {
    const id = await cluster.plan(['io01']);
    cluster.played.loseAnswer(startOf('io01'));
    cluster.site.intercept = ({ path }) =>
      /^supervision\/api\/hosts\/[^/]+$/.test(path) ? noAnswer() : undefined;
    await cluster.run(30 * MINUTE);
    expect((await cluster.row(id)).step).toMatchObject({ name: 'start' });
    expect(cluster.site.lines.filter((line) => line.includes(id))).toEqual([
      'the start of plan p-1 has waited for Supervision for 15 minutes: Supervision did not answer',
    ]);
  });

  it('a start with one node that Supervision does not answer for goes on without it', async () => {
    const id = await cluster.plan(['io01']);
    cluster.played.loseAnswer(startOf('io01'));
    cluster.site.intercept = ({ path }) =>
      path === startOf('io01').replace('/maintenance', '') ? noAnswer() : undefined;
    await cluster.run(19 * MINUTE);
    expect((await cluster.row(id)).step).toMatchObject({ name: 'start' });
    await cluster.run(2 * MINUTE);
    // It may be in maintenance: the return looks at it.
    expect(await cluster.row(id)).toMatchObject({
      state: 'running',
      step: null,
      maintained: ['io01'],
      failed: ['io01'],
    });
  });

  it('so it does though Slurm has no answer for a moment meanwhile', async () => {
    const id = await cluster.plan(['c001']);
    cluster.played.loseAnswer(startOf('c001'));
    cluster.site.intercept = ({ path }) => {
      const { at } = cluster.site;
      const isPause = at > CLUSTER_NOW + 14 * MINUTE && at < CLUSTER_NOW + 15 * MINUTE;
      if (isPause && path.startsWith('slurm')) noAnswer();
      if (path === startOf('c001').replace('/maintenance', '')) noAnswer();
    };
    await cluster.run(21 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({
      state: 'running',
      step: null,
      maintained: ['c001'],
      failed: ['c001'],
    });
  });

  it('two silences with nothing asked in between do not end it', async () => {
    const id = await cluster.plan(['io01']);
    cluster.played.loseAnswer(startOf('io01'));
    cluster.site.intercept = ({ path }) =>
      path === startOf('io01').replace('/maintenance', '') ? noAnswer() : undefined;
    await cluster.run(6 * MINUTE);
    expect((await cluster.row(id)).step).toMatchObject({ name: 'start' });
    // The machine sleeps.
    cluster.site.at += 20 * MINUTE;
    await cluster.run(10 * SECOND);
    cluster.site.intercept = () => {};
    await cluster.run(3 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({
      state: 'running',
      step: null,
      maintained: ['io01'],
      failed: [],
    });
  });

  it('so does one whose reads last longer than 5 minutes', async () => {
    const all = nodes(18, 96);
    const id = await cluster.plan(all);
    cluster.site.intercept = async ({ method, path }) => {
      const i = all.findIndex((name) => path.startsWith(startOf(name).replace('/maintenance', '')));
      if (i < 0) return;
      // Somebody takes them all meanwhile: whose maintenance it is, only the page of each node says.
      if (method === 'POST') maintStart(cluster.world, all, 'Fan', 'jdoe');
      // The pages are read 8 at a time, and each group waits for 30 seconds.
      else if (i % 8 === 0 && maintenanceOf(all[i]!) !== null) await cluster.pass(30 * SECOND);
      if (maintenanceOf(all[i]!) !== null) noAnswer();
    };
    await cluster.run(40 * MINUTE);
    // Those that were asked for may be in the maintenance of the plan: the return looks at them.
    expect(await cluster.row(id)).toMatchObject({
      state: 'running',
      step: null,
      maintained: all.slice(0, 8),
      failed: all,
    });
  });

  it('a write that the database did not confirm has an audit line, and is not made again', async () => {
    const id = await cluster.plan(NODES);
    const { lease } = cluster.server();
    const { asLeader } = lease;
    let isLost = false;
    // The write that closes the drain is saved, and its answer is lost.
    lease.asLeader = async (work) => {
      const result = await asLeader(work);
      if (isLost || !(await cluster.row(id)).drainRan) return result;
      isLost = true;
      throw new CommitUnknown('gone');
    };
    await cluster.run(6 * MINUTE);
    expect(cluster.site.audits).toEqual([
      'AUDIT user="bbui" pack="bbui" action="plan.drain" hosts="c[001-004]" result="failed" job="" message="p-1, not confirmed, it may have been saved"',
      'AUDIT user="bbui" pack="bbui" action="plan.maintenance" hosts="c[001-004]" result="ok" job="" message="p-1"',
    ]);
    expect(cluster.site.lines).toEqual(['the worker failed on plan p-1: Error: gone']);
    expect((await said()).map(([action]) => action)).toEqual(['drained', 'Start maintenance']);
    expect(drainsSent()).toBe(1);
  });

  it('a write that was lost for good is made again, and sends no second drain', async () => {
    const id = await cluster.plan(NODES);
    const { lease } = cluster.server();
    const { asLeader } = lease;
    let isLost = false;
    // The write that closes the drain is undone, and nobody knows.
    lease.asLeader = async (work) => {
      if (isLost) return asLeader(work);
      return asLeader(async (rows) => {
        const result = await work(rows);
        if (!(await rows.plan(id))?.drainRan) return result;
        isLost = true;
        throw new CommitUnknown('gone');
      });
    };
    await cluster.run(6 * MINUTE);
    expect(isLost).toBe(true);
    expect(drainsSent()).toBe(1);
    expect((await said()).map(([action]) => action)).toEqual(['drained', 'Start maintenance']);
    expect(await cluster.row(id)).toMatchObject({ drained: NODES, maintained: NODES });
  });

  it('plans that break have a line each, once, and do not hold up the others', async () => {
    const broken = [await cluster.plan(['c001']), await cluster.plan(['c002'])];
    const id = await cluster.plan(['c003']);
    const { breaking } = cluster.site;
    for (const plan of broken) breaking.add(plan);
    await cluster.run(3 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ drained: ['c003'] });
    expect(cluster.site.lines).toEqual(
      broken.map((plan) => `the worker failed on plan ${plan}: Error: unlucky ${plan}`)
    );
    breaking.clear();
    await cluster.run(MINUTE);
    for (const plan of broken) expect((await cluster.row(plan)).drainRan).toBe(true);
  });
});
