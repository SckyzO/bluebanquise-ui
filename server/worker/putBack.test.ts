import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fold } from '../../src/data/nodeset';
import { drain, resume } from '../../src/sim/slurm-actions';
import { host } from '../../src/sim/world';
import { startedNow } from '../../src/store/plans';
import { MINUTE, startCluster, type Cluster } from '../testing/cluster';

const SECOND = 1000;
const NODES = ['c001', 'c002', 'c003', 'c004'];
const nodes = (from: number, count: number) =>
  Array.from({ length: count }, (_, i) => `c${String(from + i).padStart(3, '0')}`);
const SIGNED = 'PDU swap (plan p-1, alice)';

let cluster: Cluster;
beforeEach(async () => {
  cluster = await startCluster();
});
afterEach(() => cluster.close());

const said = async () =>
  (await cluster.entries()).map(({ action, hosts, text }) => [action, fold(hosts), text]);
const inProduction = (names: readonly string[]) =>
  names.filter((name) => {
    const { slurm, sup } = host(cluster.world, name);
    return !slurm!.drain && sup.maintenance === null;
  });
const sent = (call: RegExp) => cluster.writes().filter((one) => call.test(one)).length;
const DRAIN = /^POST slurm\/api\/drain$/;
const START = /^POST supervision\/api\/hosts\/[^/]+\/maintenance$/;

// One plays two hours and a half of the cluster: about 4 s on a GitHub runner, and up to 7 on a slow one.
describe('a node that somebody puts back in service before the start', { timeout: 20_000 }, () => {
  it('is left as it was, and the return does nothing on it', async () => {
    const id = await cluster.plan(NODES, { endsAt: cluster.site.at + 10 * MINUTE });
    await cluster.run(3 * MINUTE);
    resume(cluster.world, ['c001'], 'jdoe');
    await cluster.run(4 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({
      state: 'running',
      maintained: ['c002', 'c003', 'c004'],
      failed: [],
    });
    expect(inProduction(NODES)).toEqual(['c001']);
    expect(await said()).toEqual([
      ['drained', 'c[001-004]', SIGNED],
      [
        'Start maintenance',
        'c[001-004]',
        `${SIGNED}. Already back in service, left as it was: c001.`,
      ],
    ]);

    cluster.site.calls.length = 0;
    await cluster.run(8 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'ended', held: [] });
    expect(inProduction(NODES)).toEqual(NODES);
    const changes = cluster.site.calls.filter(({ method }) => method !== 'GET');
    expect(changes.filter(({ path }) => path.includes('c001'))).toEqual([]);
    expect(changes.filter(({ path }) => path === 'slurm/api/resume')).toMatchObject([
      { body: { hosts: 'c[002-004]' } },
    ]);
  });

  it('so are all of them, two hours later, by a Start now', async () => {
    const id = await cluster.plan(NODES, { endsAt: cluster.site.at + 600 * MINUTE });
    await cluster.run(3 * MINUTE);
    const speak = cluster.played.silence('supervision');
    await cluster.run(30 * MINUTE);
    speak();
    expect(await cluster.row(id)).toMatchObject({ state: 'waiting', drained: NODES });
    resume(cluster.world, NODES, 'jdoe');
    await cluster.run(120 * MINUTE);
    await cluster.change(id, startedNow(await cluster.row(id), cluster.site.at));
    await cluster.run(2 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'running', maintained: [], failed: [] });
    expect(inProduction(NODES)).toEqual(NODES);
    expect(sent(START)).toBe(0);
    expect((await said()).at(-1)).toEqual([
      'not started',
      'c[001-004]',
      `${SIGNED}. Already back in service, left as they were: c[001-004].`,
    ]);
  });

  it('nor is one drained again, that was put back while the drain waited for its other job', async () => {
    // More than one node set can hold: two jobs.
    const all = nodes(1, 384).filter((_, i) => i % 3 !== 2);
    const id = await cluster.plan(all);
    let last: string | undefined;
    let isOver = false;
    cluster.site.intercept = ({ path }) => {
      const [, job] = /^slurm\/api\/jobs\/(.+)$/.exec(path) ?? [];
      if (job === undefined) return;
      last ??= cluster.world.actions[0]!.id;
      if (job !== last || isOver) return;
      return Response.json({ job, state: 'running', started: 0, ended: null, results: {} });
    };
    await cluster.run(2 * MINUTE);
    expect(sent(DRAIN)).toBe(2);
    expect(await cluster.row(id)).toMatchObject({ step: { name: 'drain' } });
    const waited = cluster.world.actions.find(({ id }) => id === last)!;
    expect(waited.hosts).not.toContain('c001');
    resume(cluster.world, ['c001'], 'jdoe');
    await cluster.run(MINUTE);
    isOver = true;
    await cluster.run(MINUTE);
    expect(await cluster.row(id)).toMatchObject({ step: null, drained: all, failed: [] });
    await cluster.run(2 * MINUTE);
    expect(sent(DRAIN)).toBe(2);
    expect(inProduction(all)).toEqual(['c001']);
    expect(await cluster.row(id)).toMatchObject({ state: 'running', maintained: all.slice(1) });
    // The journal says it once.
    expect((await said()).map(([action, , text]) => [action, text])).toEqual([
      ['drained', SIGNED],
      ['Start maintenance', `${SIGNED}. Already back in service, left as it was: c001.`],
    ]);
  });

  it('is not taken for one that Slurm still lists as it was before the drain', async () => {
    const at = cluster.site.at + MINUTE;
    const id = await cluster.plan(NODES, { drainAt: at, startsAt: at });
    await cluster.run(50 * SECOND);
    // The pack reads nothing of Slurm while somebody else's job runs: 45 seconds.
    const { asOf } = cluster.world.packs.slurm;
    const other = drain(cluster.world, nodes(100, 280), 'Kernel', 'jdoe');
    const before = {
      hosts: NODES.map((name) => ({ host: name, slurm_state: 'idle', reason: '' })),
      as_of: asOf / 1000,
      error: null,
      refresh: 30,
    };
    cluster.site.intercept = ({ path }) =>
      path === 'slurm/api/hosts' && other.ended === null ? Response.json(before) : undefined;
    await cluster.run(40 * SECOND);
    expect(other.ended).toBeNull();
    expect(await cluster.row(id)).toMatchObject({ drained: NODES, step: null, state: 'scheduled' });
    expect(sent(START)).toBe(0);
    await cluster.run(MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'running', maintained: NODES });
    expect((await said()).at(-1)).toEqual(['Start maintenance', 'c[001-004]', SIGNED]);
  });

  it('waits for the end of a job that resumes it, while Slurm still lists it as drained', async () => {
    const id = await cluster.plan(NODES);
    await cluster.run(4 * MINUTE + 50 * SECOND);
    const { at } = cluster.site;
    const drained = { slurm_state: 'drained', reason: `[bbui] ${SIGNED}` };
    const before = {
      hosts: NODES.map((name) => ({ host: name, ...drained })),
      as_of: at / 1000,
      error: null,
      refresh: 30,
    };
    const job = { job: 'x1', action: 'resume', by: 'jdoe', reason: '', hosts: 'c001,c[100-379]' };
    // The pack reads nothing of Slurm while it runs the job of jdoe, which has c001 back by now.
    resume(cluster.world, ['c001'], 'jdoe');
    const isRunning = () => cluster.site.at < at + 2 * MINUTE;
    cluster.site.intercept = ({ path }) => {
      if (!isRunning()) return;
      if (path === 'slurm/api/hosts') return Response.json(before);
      if (path !== 'slurm/api/jobs') return;
      const running = { ...job, state: 'running', started: at / 1000, ended: null, results: {} };
      return Response.json({ jobs: [running] });
    };
    await cluster.run(MINUTE);
    expect(sent(START)).toBe(3);
    expect(await cluster.row(id)).toMatchObject({ step: { name: 'start' } });
    await cluster.run(3 * MINUTE);
    expect(sent(START)).toBe(3);
    expect(await cluster.row(id)).toMatchObject({ state: 'running', maintained: NODES.slice(1) });
    expect((await said()).at(-1)).toEqual([
      'Start maintenance',
      'c[001-004]',
      `${SIGNED}. Already back in service, left as it was: c001.`,
    ]);
  });

  it('does not wait for the job that resumes a node that the plan did not drain', async () => {
    drain(cluster.world, ['c001'], 'DIMM', 'jdoe');
    await cluster.run(MINUTE);
    const id = await cluster.plan(NODES);
    await cluster.run(4 * MINUTE + 50 * SECOND);
    const drained = NODES.slice(1);
    expect(await cluster.row(id)).toMatchObject({ drained });
    // jdoe takes c001 back, in a job on many other nodes that goes on.
    const job = { job: 'x1', action: 'resume', by: 'jdoe', reason: '', hosts: 'c001,c[100-379]' };
    const running = { ...job, state: 'running', started: cluster.site.at / 1000, ended: null };
    cluster.site.intercept = ({ path }) =>
      path === 'slurm/api/jobs'
        ? Response.json({ jobs: [{ ...running, results: {} }] })
        : undefined;
    await cluster.run(MINUTE);
    expect(await cluster.row(id)).toMatchObject({
      state: 'running',
      step: null,
      maintained: drained,
    });
  });
});
