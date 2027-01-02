import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { startedNow } from '../../src/store/plans';
import { CLUSTER_NOW, MINUTE, startCluster, type Cluster } from '../testing/cluster';

const SECOND = 1000;
const NODES = ['c001', 'c002', 'c003', 'c004'];
/** 10:00, for plans made at 09:00. */
const DUE = CLUSTER_NOW + 60 * MINUTE;
const LATER = { drainAt: DUE, startsAt: DUE + 30 * MINUTE, endsAt: DUE + 180 * MINUTE };
/** Drained in time, and the start at 10:00. */
const DRAINED = { ...LATER, drainAt: DUE - 10 * MINUTE, startsAt: DUE };
const DUE_AT = 'Not started: due at 2026-12-28 10:00 UTC';

let cluster: Cluster;
beforeEach(async () => {
  cluster = await startCluster();
});
afterEach(() => cluster.close());

/** The first ticks of the site, up to this time after the drain is due, less when it is negative. */
async function runTo(sinceDue: number): Promise<void> {
  const { site } = cluster;
  if (site.at === CLUSTER_NOW) site.at = DUE - 12 * MINUTE;
  await cluster.run(DUE + sinceDue - site.at);
}

/** No server runs until this time after the drain is due. */
async function downUntil(sinceDue: number): Promise<void> {
  await cluster.restart();
  cluster.site.at = DUE + sinceDue;
  await cluster.tick();
}

const BUSY = 'already in a running job';
const said = async () => (await cluster.entries()).map(({ action, text }) => [action, text]);
const texts = async () => (await said()).map(([, text]) => text);
const sent = (call: string) => cluster.writes().filter((one) => one === call).length;
const drainsSent = () => sent('POST slurm/api/drain');
const states = () => {
  const { byName } = cluster.world;
  return {
    drained: NODES.filter((name) => byName.get(name)!.slurm!.drain),
    inMaintenance: NODES.filter((name) => byName.get(name)!.sup.maintenance !== null),
  };
};
const NOBODY = { drained: [], inMaintenance: [] };
const startNow = async (id: string) =>
  cluster.change(id, startedNow(await cluster.row(id), cluster.site.at));
/** A cancel, as the API writes it for a plan that has drained nothing. */
const cancel = (id: string) =>
  cluster.change(id, { state: 'cancelled', cancelledAt: cluster.site.at });

describe('the entry of a plan that was not started', () => {
  it('says when BBUI was down', async () => {
    const id = await cluster.plan(NODES, LATER);
    await runTo(-2 * MINUTE);
    await downUntil(72 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'waiting', step: null, drainRan: false });
    expect(await cluster.entries()).toMatchObject([
      {
        kind: 'plan',
        action: 'not started',
        hosts: NODES,
        text: `${DUE_AT}, BBUI was down from 2026-12-28 09:58 to 2026-12-28 11:12 UTC`,
        by: 'bbui',
        at: DUE + 72 * MINUTE,
        plan: id,
      },
    ]);
    expect(cluster.writes()).toEqual([]);
    expect(cluster.site.audits).toEqual([
      'AUDIT user="bbui" pack="bbui" action="plan.wait" hosts="c[001-004]" result="ok" job="" message="p-1"',
    ]);
    await cluster.run(MINUTE);
    expect(await said()).toHaveLength(1);
  });

  it.each([
    ['a pack that did not answer', () => cluster.played.silence('slurm'), 'Slurm did not answer'],
    [
      'the level of the account',
      () => cluster.played.setLevel('viewer'),
      'bbui needs the operator level',
    ],
    [
      'its login',
      () => (cluster.site.intercept = () => Response.json({}, { status: 401 })),
      'the packs refused the login of bbui',
    ],
  ])('says so of %s', { timeout: 20_000 }, async (_, breakIt, why) => {
    await cluster.plan(NODES, LATER);
    await runTo(-2 * MINUTE);
    breakIt();
    await runTo(16 * MINUTE);
    expect(await said()).toEqual([['not started', `${DUE_AT}, ${why}`]]);
    expect(drainsSent()).toBe(0);
  });

  it('says both when BBUI was down for a part of the 15 minutes', async () => {
    await cluster.plan(NODES, LATER);
    await runTo(-2 * MINUTE);
    cluster.played.silence('slurm');
    await downUntil(4 * MINUTE);
    await runTo(16 * MINUTE);
    expect(await texts()).toEqual([
      `${DUE_AT}, BBUI was down from 2026-12-28 09:58 to 2026-12-28 10:04 UTC, and Slurm did not answer`,
    ]);
  });

  it('of several times without BBUI, gives the one that took the most of the 15 minutes', async () => {
    await cluster.plan(NODES, LATER);
    await runTo(-11 * MINUTE);
    cluster.played.silence('slurm');
    // The longest, and for one minute alone after the drain was due.
    await downUntil(1 * MINUTE);
    await runTo(3 * MINUTE);
    await downUntil(9 * MINUTE);
    await runTo(11 * MINUTE);
    await downUntil(13 * MINUTE);
    await runTo(16 * MINUTE);
    expect(await texts()).toEqual([
      `${DUE_AT}, BBUI was down from 2026-12-28 10:03 to 2026-12-28 10:09 UTC, and Slurm did not answer`,
    ]);
  });

  it('says nothing of a time without BBUI that ended before, nor of a restart', async () => {
    await cluster.plan(NODES, LATER);
    await runTo(-9 * MINUTE);
    cluster.played.silence('slurm');
    await downUntil(-1 * MINUTE);
    await runTo(5 * MINUTE);
    await downUntil(5 * MINUTE + 50 * SECOND);
    await runTo(16 * MINUTE);
    expect(await cluster.repository.gapsSince(0)).toHaveLength(2);
    expect(await texts()).toEqual([`${DUE_AT}, Slurm did not answer`]);
  });

  it('says only when it was due once nobody knows why', async () => {
    await cluster.plan(NODES, LATER);
    cluster.played.silence('slurm');
    await runTo(14 * MINUTE + 50 * SECOND);
    // The new server has asked for nothing yet.
    await downUntil(15 * MINUTE + 10 * SECOND);
    expect(await texts()).toEqual([DUE_AT]);
  });

  it.each(['slurm', 'supervision'] as const)(
    'names no pack that the site may not have: %s',
    async (pack) => {
      cluster.played.remove(pack);
      await cluster.plan(pack === 'slurm' ? ['io01'] : NODES, LATER);
      await runTo(-1 * MINUTE);
      // The new server has read the packs once: one 404 does not tell yet.
      await downUntil(14 * MINUTE + 50 * SECOND);
      await runTo(16 * MINUTE);
      expect(await texts()).toEqual([
        `${DUE_AT}, BBUI was down from 2026-12-28 09:59 to 2026-12-28 10:14 UTC`,
      ]);
    }
  );

  it('gives the silence that a step met once it was open', async () => {
    const id = await cluster.plan(NODES, LATER);
    cluster.played.delay('slurm/api/drain');
    await runTo(0);
    expect(await cluster.row(id)).toMatchObject({ step: { name: 'drain' } });
    const speak = cluster.played.silence('slurm');
    await downUntil(90 * SECOND);
    await runTo(60 * MINUTE);
    // Only Slurm can say what became of the call.
    expect(await cluster.row(id)).toMatchObject({ state: 'scheduled', step: { name: 'drain' } });
    speak();
    await cluster.run(3 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'waiting', step: null });
    expect(await texts()).toEqual([
      `${DUE_AT}, BBUI was down from 2026-12-28 10:00 to 2026-12-28 10:01 UTC, and Slurm did not answer`,
    ]);
  }, 20_000);

  it('gives that silence beside the nodes that were refused before it', async () => {
    const id = await cluster.plan(NODES, LATER);
    const theirs = {
      job: 'j9',
      action: 'drain',
      by: 'jdoe',
      reason: 'Kernel',
      hosts: 'c001',
      state: 'running',
      started: DUE / 1000,
      ended: null,
    };
    cluster.site.intercept = ({ path }) =>
      path === 'slurm/api/jobs' ? Response.json({ jobs: [theirs] }) : undefined;
    cluster.played.delay('slurm/api/drain');
    await runTo(0);
    expect((await cluster.row(id)).work.get('c001')).toMatchObject({ note: BUSY });
    const speak = cluster.played.silence('slurm');
    await downUntil(30 * SECOND);
    await runTo(60 * MINUTE);
    speak();
    await cluster.run(3 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'waiting', step: null });
    expect(await texts()).toEqual([
      `${DUE_AT}, ${BUSY} (c001), and Slurm did not answer (c[002-004])`,
    ]);
  }, 20_000);

  it('does not give a silence from before another server had the plans', async () => {
    const id = await cluster.plan(NODES, LATER);
    const { repository, site } = cluster;
    await runTo(-1 * MINUTE);
    const speak = cluster.played.silence('slurm');
    await runTo(5 * MINUTE);
    speak();
    const leadAs = (holder: string | null) =>
      repository.write((rows) => rows.setWorker(holder, site.at));
    // The other one leaves the plan to a person, who starts it, and stops.
    await leadAs('another server');
    await cluster.change(id, { state: 'waiting' });
    site.at += 60 * MINUTE;
    await leadAs('another server');
    await startNow(id);
    await leadAs(null);
    site.at += 20 * MINUTE;
    await cluster.run(MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'waiting' });
    expect(await texts()).toEqual([
      'Not started: due at 2026-12-28 11:05 UTC, BBUI was down from 2026-12-28 11:05 to 2026-12-28 11:25 UTC',
    ]);
  });

  it('gives the words of a pack that refused, on one line that fits', async () => {
    await cluster.plan(NODES, LATER);
    const job = {
      job: `j9\n\0${'9'.repeat(2000)}`,
      hosts: 'c[001',
      state: 'running',
      started: DUE / 1000,
      ended: null,
    };
    cluster.site.intercept = ({ path }) =>
      path === 'slurm/api/jobs' ? Response.json({ jobs: [job] }) : undefined;
    await runTo(16 * MINUTE);
    const [text] = await texts();
    expect(text).toMatch(
      /UTC, BBUI cannot read the node set of job j9 9{190,200}…, which Slurm's pack still runs$/
    );
  });

  it('gives those of a drain that was refused at each call', async () => {
    const id = await cluster.plan(NODES, LATER);
    const error = 'Already in a running job: c001';
    cluster.site.intercept = ({ path }) =>
      path === 'slurm/api/drain' ? Response.json({ error }, { status: 409 }) : undefined;
    await runTo(16 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'waiting', step: null, failed: [] });
    expect(await texts()).toEqual([`${DUE_AT}, ${error}`]);
  });

  it('names the nodes that were refused, and what holds each of them', async () => {
    const id = await cluster.plan(NODES, LATER);
    const others = {
      job: 'j9',
      action: 'drain',
      by: 'jdoe',
      reason: 'Kernel',
      hosts: 'c001',
      state: 'running',
      started: DUE / 1000,
      ended: null,
    };
    cluster.site.intercept = ({ path }) => {
      if (path === 'slurm/api/jobs') return Response.json({ jobs: [others] });
      if (path !== 'slurm/api/drain') return;
      return Response.json({ error: 'The controller is in backup mode.' }, { status: 409 });
    };
    await runTo(16 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'waiting', step: null, failed: [] });
    expect(await texts()).toEqual([
      `${DUE_AT}, already in a running job (c001), and the controller is in backup mode (c[002-004])`,
    ]);
  });

  it('names those of a start that the job of somebody else holds', async () => {
    const id = await cluster.plan(NODES, DRAINED);
    await runTo(-2 * MINUTE);
    const theirs = {
      job: 'j9',
      action: 'resume',
      by: 'jdoe',
      reason: '',
      hosts: 'c[001-002]',
      state: 'running',
      started: (DUE - MINUTE) / 1000,
      ended: null,
    };
    cluster.site.intercept = ({ path }) => {
      if (path === 'slurm/api/jobs') return Response.json({ jobs: [theirs] });
      if (!/^supervision\/api\/hosts\/c00[34]\/maintenance$/.test(path)) return;
      return new Response('', { status: 500 });
    };
    await runTo(16 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'waiting', drained: NODES });
    expect((await said()).at(-1)).toEqual([
      'not started',
      `${DUE_AT}, already in a running job (c[001-002]), and Supervision did not answer (c[003-004])`,
    ]);
  });

  it('forgets a silence that is over', async () => {
    await cluster.plan(NODES, LATER);
    const speak = cluster.played.silence('slurm');
    await runTo(5 * MINUTE);
    speak();
    const error = 'Already in a running job: c001';
    cluster.site.intercept = ({ path }) =>
      path === 'slurm/api/drain' ? Response.json({ error }, { status: 409 }) : undefined;
    await runTo(16 * MINUTE);
    expect(await texts()).toEqual([`${DUE_AT}, ${error}`]);
  });

  it('does not give the silence of the drain for the start, when the machine sleeps', async () => {
    const id = await cluster.plan(NODES, LATER);
    const speak = cluster.played.silence('slurm');
    await runTo(5 * MINUTE);
    speak();
    await runTo(25 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ drained: NODES });
    // The same server goes on, 25 minutes later.
    cluster.site.at = DUE + 50 * MINUTE;
    await cluster.run(MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'waiting' });
    expect((await texts()).at(-1)).toBe(
      'Not started: due at 2026-12-28 10:30 UTC, BBUI was down from 2026-12-28 10:25 to 2026-12-28 10:50 UTC'
    );
  });

  it('gives the outage alone for a drain that it cut, and that never reached Slurm', async () => {
    const id = await cluster.plan(NODES, LATER);
    cluster.played.delay('slurm/api/drain');
    await runTo(0);
    expect(await cluster.row(id)).toMatchObject({ step: { name: 'drain' } });
    await downUntil(20 * MINUTE);
    await cluster.run(3 * MINUTE);
    expect(drainsSent()).toBe(1);
    expect(await cluster.row(id)).toMatchObject({ state: 'waiting', step: null });
    expect(await texts()).toEqual([
      `${DUE_AT}, BBUI was down from 2026-12-28 10:00 to 2026-12-28 10:20 UTC`,
    ]);
  });

  it('is written for a start too, whose nodes stay drained', async () => {
    const id = await cluster.plan(NODES, DRAINED);
    await runTo(-2 * MINUTE);
    const speak = cluster.played.silence('supervision');
    await runTo(16 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'waiting', drained: NODES });
    expect((await said()).at(-1)).toEqual(['not started', `${DUE_AT}, Supervision did not answer`]);
    speak();
    await startNow(id);
    await cluster.run(MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'running', maintained: NODES });
    expect(drainsSent()).toBe(1);
  });

  it('is not written over a cancel', async () => {
    const id = await cluster.plan(NODES, LATER);
    cluster.played.silence('slurm');
    await runTo(15 * MINUTE);
    const { plans } = cluster.repository;
    cluster.repository.plans = async (filter) => {
      const rows = await plans(filter);
      await cancel(id);
      return rows;
    };
    await cluster.run(MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'cancelled' });
    expect(await said()).toEqual([]);
  });
});

describe('Start now', () => {
  it('runs the drain, then the start, and keeps the end', async () => {
    const id = await cluster.plan(NODES, LATER);
    await runTo(-2 * MINUTE);
    await downUntil(20 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'waiting' });
    await startNow(id);
    await cluster.run(MINUTE);
    expect(await cluster.row(id)).toMatchObject({
      state: 'running',
      drained: NODES,
      maintained: NODES,
      endsAt: LATER.endsAt,
    });
    expect((await said()).map(([action]) => action)).toEqual([
      'not started',
      'drained',
      'Start maintenance',
    ]);
  });

  it('missed in its turn, says that it was due then', async () => {
    const id = await cluster.plan(NODES, LATER);
    await runTo(-2 * MINUTE);
    await downUntil(20 * MINUTE);
    await startNow(id);
    cluster.played.silence('slurm');
    await runTo(36 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'waiting' });
    expect((await texts())[1]).toBe(
      'Not started: due at 2026-12-28 10:20 UTC, Slurm did not answer'
    );
  });
});

describe('a Drain only plan whose nodes are drained', () => {
  const ALONE = { ...LATER, kind: 'drain' } as const;

  it('is never late: it starts once BBUI is back', async () => {
    const id = await cluster.plan(NODES, ALONE);
    await runTo(10 * MINUTE);
    await downUntil(50 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'running', drained: NODES });
    await runTo(182 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'ended', held: [] });
    expect((await said()).map(([action]) => action)).toEqual(['drained', 'Resume', 'ended']);
    expect(states()).toEqual(NOBODY);
  }, 20_000);

  it('starts though its packs do not answer: it asks them nothing', async () => {
    const id = await cluster.plan(NODES, ALONE);
    await runTo(10 * MINUTE);
    cluster.played.silence('slurm');
    await cluster.restart();
    await runTo(30 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'running', drained: NODES });
  });

  it('ends late when BBUI was down over its start and its end, and the next plan waits', async () => {
    const id = await cluster.plan(NODES, ALONE);
    const { endsAt } = ALONE;
    const times = { drainAt: endsAt, startsAt: endsAt + MINUTE, endsAt: endsAt + 300 * MINUTE };
    const second = await cluster.plan(NODES, times);
    await runTo(10 * MINUTE);
    await downUntil(254 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'running' });
    expect(await cluster.row(second)).toMatchObject({ step: null, drainRan: false });
    await cluster.run(3 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'ended', drained: NODES, held: [] });
    expect(await cluster.row(second)).toMatchObject({ drained: NODES });
    const mine = (await cluster.entries()).filter(({ plan }) => plan === id);
    expect(mine.map(({ action }) => action)).toEqual(['drained', 'Resume', 'ended']);
    expect(mine.at(-1)!.text).toMatch(/ The end ran 74 minutes late\.$/);
    expect(cluster.writes().filter((call) => call.includes(' slurm/'))).toEqual([
      'POST slurm/api/drain',
      'POST slurm/api/resume',
      'POST slurm/api/drain',
    ]);
  });
});

describe('a plan whose end passes before its start', () => {
  const CANCELLED = ['cancelled', 'Not started before its end'];

  it('is cancelled, and its drained nodes come back', async () => {
    const id = await cluster.plan(NODES, { ...DRAINED, endsAt: DUE + 20 * MINUTE });
    await runTo(-2 * MINUTE);
    const speak = cluster.played.silence('supervision');
    await runTo(19 * MINUTE + 50 * SECOND);
    speak();
    expect(await cluster.row(id)).toMatchObject({ state: 'waiting', returning: false });
    cluster.site.audits.length = 0;
    await cluster.run(10 * SECOND);
    const at = DUE + 20 * MINUTE;
    expect(await cluster.row(id)).toMatchObject({
      state: 'cancelled',
      cancelledAt: at,
      returning: true,
      returningAt: at,
    });
    expect((await cluster.entries()).at(-1)).toMatchObject({ hosts: NODES, by: 'bbui', at });
    expect(cluster.site.audits).toEqual([
      'AUDIT user="bbui" pack="bbui" action="plan.expire" hosts="c[001-004]" result="ok" job="" message="p-1"',
    ]);
    await cluster.run(MINUTE);
    expect(await cluster.row(id)).toMatchObject({
      state: 'cancelled',
      returning: false,
      held: [],
    });
    expect(states()).toEqual(NOBODY);
    expect((await said()).slice(-2).map(([action]) => action)).toEqual(['cancelled', 'Resume']);
    expect(await said()).toContainEqual(CANCELLED);
  });

  it('that had drained nothing frees the plan that waits for it, in the same write', async () => {
    const endsAt = DUE + 20 * MINUTE;
    const id = await cluster.plan(NODES, { ...LATER, startsAt: DUE, endsAt });
    const next = { drainAt: endsAt, startsAt: endsAt + 5 * MINUTE, endsAt: endsAt + 60 * MINUTE };
    const second = await cluster.plan(NODES, next);
    const speak = cluster.played.silence('slurm');
    await runTo(19 * MINUTE + 50 * SECOND);
    speak();
    const before = await cluster.repository.revision();
    await cluster.run(10 * SECOND);
    expect(await cluster.row(id)).toMatchObject({ state: 'cancelled', returning: false, held: [] });
    expect(await cluster.row(second)).toMatchObject({ freedAt: endsAt, drainRan: false });
    expect(await cluster.repository.revision()).toBe(before + 1);
    expect((await said()).at(-1)).toEqual(CANCELLED);
    expect(cluster.writes()).toEqual([]);
    await cluster.run(MINUTE);
    expect(await cluster.row(second)).toMatchObject({ drained: NODES });
  });

  it('is cancelled at once after an outage, though another one still has its nodes', async () => {
    const endsAt = DUE + 20 * MINUTE;
    const ids = [
      await cluster.plan(NODES, { ...LATER, startsAt: DUE, endsAt }),
      await cluster.plan(NODES, { drainAt: endsAt, startsAt: endsAt, endsAt: endsAt + MINUTE }),
    ];
    await runTo(-2 * MINUTE);
    await downUntil(60 * MINUTE);
    for (const id of ids) {
      expect(await cluster.row(id)).toMatchObject({ state: 'cancelled', returning: false });
    }
    expect(await said()).toEqual([CANCELLED, CANCELLED]);
    expect(cluster.writes()).toEqual([]);
  });

  it('closes first the drain that is open, then brings back what it took', async () => {
    const id = await cluster.plan(NODES, { ...LATER, startsAt: DUE, endsAt: DUE + 5 * MINUTE });
    let isOver = false;
    cluster.site.intercept = ({ path }) => {
      const [, job] = /^slurm\/api\/jobs\/(.+)$/.exec(path) ?? [];
      if (job === undefined || isOver) return;
      return Response.json({ job, state: 'running', started: 0, ended: null, results: {} });
    };
    await runTo(8 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'scheduled', step: { name: 'drain' } });
    isOver = true;
    await cluster.run(2 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ state: 'cancelled', returning: false, held: [] });
    expect((await said()).map(([action]) => action)).toEqual(['drained', 'cancelled', 'Resume']);
    expect(states()).toEqual(NOBODY);
  });

  it('or the one that no node took', async () => {
    const id = await cluster.plan(NODES, { ...LATER, startsAt: DUE, endsAt: DUE + 5 * MINUTE });
    cluster.site.intercept = ({ path }) =>
      path === 'slurm/api/drain'
        ? Response.json({ error: 'Already in a running job' }, { status: 409 })
        : undefined;
    await runTo(4 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({ step: { name: 'drain' } });
    await runTo(5 * MINUTE);
    expect(await cluster.row(id)).toMatchObject({
      state: 'cancelled',
      returning: false,
      step: null,
      work: new Map(),
    });
    expect(await said()).toEqual([CANCELLED]);
  });

  it('is not cancelled twice when a person was faster', async () => {
    const id = await cluster.plan(NODES, { ...LATER, startsAt: DUE, endsAt: DUE + MINUTE });
    cluster.played.silence('slurm');
    await runTo(50 * SECOND);
    const { plans } = cluster.repository;
    cluster.repository.plans = async (filter) => {
      const rows = await plans(filter);
      await cancel(id);
      return rows;
    };
    await cluster.run(MINUTE);
    expect(await said()).toEqual([]);
  });
});
