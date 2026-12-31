import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { expand } from '../../src/data/nodeset';
import { drain, resume } from '../../src/sim/slurm-actions';
import { advance, host } from '../../src/sim/world';
import { CLUSTER_NOW, MINUTE, startCluster, type Cluster } from '../testing/cluster';

// A server that stops in the middle of a step, and the one that takes over.

const SECOND = 1000;
const NODES = ['c001', 'c002', 'c003', 'c004'];
/** Ends 10 minutes after it was made: drained at 1, in maintenance at 5. */
const SHORT = { endsAt: CLUSTER_NOW + 10 * MINUTE };
const SIGNED = 'PDU swap (plan p-1, alice)';

const DRAIN = /^POST slurm\/api\/drain$/;
const START = /^POST supervision\/api\/hosts\/[^/]+\/maintenance$/;
const PROBE = /^POST supervision\/api\/hosts\/[^/]+\/probe$/;
const STOP = /^DELETE supervision\/api\/hosts\/[^/]+\/maintenance$/;
const RESUME = /^POST slurm\/api\/resume$/;

let cluster: Cluster;
beforeEach(async () => {
  cluster = await startCluster();
});
afterEach(() => cluster.close());

const sent = (call: RegExp) => cluster.writes().filter((one) => call.test(one)).length;
const out = (names: readonly string[]) => ({
  drained: names.filter((name) => host(cluster.world, name).slurm!.drain),
  inMaintenance: names.filter((name) => host(cluster.world, name).sup.maintenance !== null),
});
const NOBODY = { drained: [], inMaintenance: [] };
const said = async () => (await cluster.entries()).map(({ action, hosts }) => [action, hosts]);

/** Ticks until this is so, for the 20 minutes that a plan takes at most. */
async function runUntil(isSo: () => boolean): Promise<void> {
  for (let ticks = 0; ticks < 120 && !isSo(); ticks += 1) await cluster.run(10 * SECOND);
  expect(isSo()).toBe(true);
}

/**
 * Runs until the server makes the first of these calls, and stops it there: once the packs have done
 * it, before it hears of it, or before the call leaves. Another server is ready to take over.
 */
async function cutAt(call: RegExp, isDone = true): Promise<void> {
  const { site } = cluster;
  let isCut = false;
  const cut = async ({ method, path }: { method: string; path: string }) => {
    if (isCut || !call.test(`${method} ${path}`)) return;
    isCut = true;
    await cluster.restart();
    if (!isDone) throw new TypeError('fetch failed', { cause: { code: 'ECONNRESET' } });
  };
  site[isDone ? 'answered' : 'intercept'] = cut;
  await runUntil(() => isCut).catch((error: Error) => {
    // What the first server still tries to write is refused.
    if (!isCut || error.name !== 'LeaseLost') throw error;
  });
}

/** Another server ends the plan of a stopped one, with one entry a step. Gives the calls in all. */
async function endAfterCut(call: RegExp, isDone = true): Promise<number> {
  const id = await cluster.plan(NODES, SHORT);
  await cutAt(call, isDone);
  await cluster.run(20 * MINUTE);
  expect(await cluster.row(id)).toMatchObject({ state: 'ended', held: [], failed: [] });
  expect(out(NODES)).toEqual(NOBODY);
  const actions = ['drained', 'Start maintenance', 'End maintenance', 'Resume', 'ended'];
  expect(await said()).toEqual(actions.map((action) => [action, NODES]));
  return sent(call);
}

describe('a stop between a call and its answer', () => {
  it.each([
    ['the drain', DRAIN, true, 1],
    ['the drain, before it leaves', DRAIN, false, 2],
    ['the start', START, true, 4],
    ['the end of the maintenance', STOP, true, 4],
    ['the resume', RESUME, true, 1],
    ['the resume, before it leaves', RESUME, false, 2],
  ])(
    '%s: the next server goes on, and calls once more only for what was not done',
    async (_, call, isDone, calls) => {
      expect(await endAfterCut(call, isDone)).toBe(calls);
    },
    20_000
  );

  it('the probe: the next server probes each node again, with no word on the first pass', async () => {
    expect(await endAfterCut(PROBE)).toBe(2 * NODES.length);
  });

  it('of a start, then a cancel: no other node is taken, and all come back', async () => {
    const all = Array.from({ length: 24 }, (_, i) => `c${String(i + 18).padStart(3, '0')}`);
    const id = await cluster.plan(all);
    await cutAt(START);
    const taken = sent(START);
    expect(taken).toBeLessThan(all.length);
    expect(out(all).inMaintenance).toHaveLength(taken);
    const { at } = cluster.site;
    const cancel = { cancelledAt: at, returning: true, returningAt: at };
    await cluster.change(id, { state: 'cancelled', ...cancel });
    await cluster.run(5 * MINUTE);
    expect(sent(START)).toBe(taken);
    expect(await cluster.row(id)).toMatchObject({
      state: 'cancelled',
      returning: false,
      maintained: all.slice(0, taken),
      held: [],
    });
    expect(out(all)).toEqual(NOBODY);
  });

  it.each([
    ['drain', DRAIN, 'drained'],
    ['resume', RESUME, 'Resume'],
  ])('of a %s whose job the pack has dropped since: the nodes tell', async (_, call, action) => {
    const id = await cluster.plan(NODES, SHORT);
    await runUntil(() => sent(call) > 0);
    // The row has its job.
    expect((await cluster.row(id)).work.size).toBe(4);
    await cluster.restart();
    cluster.site.intercept = ({ path }) =>
      path.startsWith('slurm/api/jobs/')
        ? Response.json({ error: 'No such job' }, { status: 404 })
        : undefined;
    await cluster.run(2 * MINUTE);
    expect(sent(call)).toBe(1);
    expect(await said()).toContainEqual([action, NODES]);
    expect(await cluster.row(id)).toMatchObject({ failed: [] });
  });
});

describe('a resume whose server stopped', () => {
  it('names no node that a person takes while the jobs of the others are looked for', async () => {
    const all = Array.from({ length: 16 }, (_, i) => `c${String(i + 1).padStart(3, '0')}`);
    await cluster.plan(all, SHORT);
    await cutAt(RESUME, false);
    const { site, world } = cluster;
    world.caps.actions = 200;
    advance(world, site.at + 2 * SECOND);
    for (let i = 100; i < 160; i += 1) drain(world, [`c${i}`], 'Kernel', 'jdoe');
    const c001 = host(world, 'c001');
    const isTaken = () => c001.sup.maintenance !== null;
    let lookups = 0;
    const resumed: { names: string[]; isTaken: boolean }[] = [];
    site.intercept = ({ method, path, body }) => {
      if (`${method} ${path}` === 'POST slurm/api/resume') {
        resumed.push({ names: expand((body as { hosts: string }).hosts), isTaken: isTaken() });
      }
      if (path !== 'slurm/api/jobs?host=c016') return;
      lookups += 1;
      if (lookups === 2) c001.sup.maintenance = { by: 'jdoe', reason: 'Hands in', since: site.at };
      // Its job stays unknown for a while: it is looked for at each read.
      return lookups < 5 ? Response.json({}, { status: 503 }) : undefined;
    };
    await cluster.run(5 * MINUTE);
    expect(lookups).toBeGreaterThan(2);
    expect(resumed.filter(({ names, isTaken }) => isTaken && names.includes('c001'))).toEqual([]);
    expect(resumed.flatMap(({ names }) => names).sort()).toEqual(all);
  });

  /**
   * What its job says once it has ended: c003 has failed, and is still drained. `late`: by how many
   * seconds the clock of the pack is behind BBUI's.
   */
  function failOnC003(late = 0) {
    cluster.site.intercept = ({ path }) => {
      const job = cluster.world.actions.find(({ action }) => action === 'resume');
      if (job === undefined || job.ended === null) return;
      const { id, by, started, ended } = job;
      const node = host(cluster.world, 'c003').slurm!;
      Object.assign(node, { drain: true, reason: `[bbui] ${SIGNED}` });
      const results = Object.fromEntries(
        NODES.map((name) => [name, { ok: name !== 'c003', detail: `${name} refused` }])
      );
      const listed = {
        ...{ job: id, action: 'resume', by, reason: '', hosts: 'c[001-004]', state: 'failed' },
        ...{ started: Math.floor(started / 1000) - late, ended: ended / 1000 - late, results },
      };
      if (path === `slurm/api/jobs/${id}`) return Response.json(listed);
      if (path.startsWith('slurm/api/jobs')) return Response.json({ jobs: [listed] });
    };
  }

  it.each([
    ['in whole seconds', 0],
    ['on a clock 30 seconds behind', 30],
  ])(
    'is found by its time, %s: a node that it failed on is not asked for again',
    async (_, late) => {
      const id = await cluster.plan(NODES, SHORT);
      // The step begins at the end of a second, and its job at the beginning of the same one.
      cluster.site.at += 990;
      await cutAt(RESUME);
      failOnC003(late);
      await cluster.run(5 * MINUTE);
      expect(sent(RESUME)).toBe(1);
      expect(await cluster.row(id)).toMatchObject({ state: 'held', held: ['c003'] });
      expect((await cluster.entries()).at(-1)!.text).toBe(
        `${SIGNED}. Failed on c003: the node refused.`
      );
    }
  );

  it('is found behind 60 newer jobs of other nodes', async () => {
    const id = await cluster.plan(NODES, SHORT);
    await cutAt(RESUME);
    cluster.world.caps.actions = 200;
    advance(cluster.world, cluster.site.at + 2 * SECOND);
    failOnC003();
    for (let i = 100; i < 160; i += 1) drain(cluster.world, [`c${i}`], 'Kernel', 'jdoe');
    const { intercept } = cluster.site;
    cluster.site.intercept = (call) =>
      call.path === 'slurm/api/jobs' ? undefined : intercept(call);
    await cluster.run(5 * MINUTE);
    expect(sent(RESUME)).toBe(1);
    expect(await cluster.row(id)).toMatchObject({ state: 'held', held: ['c003'] });
  });

  it('is not taken for that of another plan, which gave the nodes back a moment before', async () => {
    const { site } = cluster;
    const minute = (n: number) => CLUSTER_NOW + n * MINUTE;
    const drainOnly = { kind: 'drain' } as const;
    const first = { drainAt: minute(1), startsAt: minute(2), endsAt: minute(6) };
    const second = { drainAt: minute(6), startsAt: minute(12), endsAt: minute(20) };
    await cluster.plan(NODES, { ...drainOnly, ...first });
    const id = await cluster.plan(NODES, { ...drainOnly, ...second });
    await cluster.run(6 * MINUTE);
    while (!(await cluster.row(id)).drainRan) await cluster.run(10 * SECOND);
    expect(sent(RESUME)).toBe(1);
    const cancel = { cancelledAt: site.at, returning: true, returningAt: site.at };
    await cluster.change(id, { state: 'cancelled', ...cancel });
    await cutAt(RESUME, false);
    // Less than a minute after the resume of the first.
    expect(site.at - minute(6)).toBeLessThan(MINUTE);
    await cluster.run(5 * MINUTE);
    expect(sent(RESUME)).toBe(3);
    expect(await cluster.row(id)).toMatchObject({ returning: false, held: [] });
    expect(out(NODES)).toEqual(NOBODY);
  });

  it('is not taken for an older one of the same nodes', async () => {
    const id = await cluster.plan(NODES, SHORT);
    // Another plan had them until then.
    cluster.site.at += SECOND;
    advance(cluster.world, cluster.site.at);
    resume(cluster.world, NODES, 'bbui');
    await cutAt(RESUME, false);
    await cluster.run(5 * MINUTE);
    expect(sent(RESUME)).toBe(2);
    expect(await cluster.row(id)).toMatchObject({ state: 'ended', held: [] });
    expect(out(NODES)).toEqual(NOBODY);
  });
});
