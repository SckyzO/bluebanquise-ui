import { describe, expect, it, vi } from 'vitest';
import { newPlan } from '../../src/store/plans';
import type { PlanRow, StepName } from '../db/repository';
import { planInput } from '../testing/cluster';
import { createNodeReader, type Nodes } from './nodes';
import type { Answer } from './packs';
import type { PlanPack, Presence } from './reads';

const NOW = Date.UTC(2026, 11, 28, 9);
const HOSTS = ['c001', 'c002', 'io01'];
const nodesOf = (count: number) => Array.from({ length: count }, (_, i) => `c00${i + 1}`);

const planOf = (changes: Partial<PlanRow> = {}): PlanRow => ({
  ...newPlan(planInput(NOW, HOSTS, {}), 'p-1', HOSTS, 'alice', NOW),
  returningAt: null,
  drainEnded: null,
  freedAt: null,
  step: null,
  slurmUntil: null,
  work: new Map(),
  ...changes,
});

const ok = (body: unknown): Answer<unknown> => ({ status: 200, body });
const SILENT = { silent: 'connection refused' };
const job = (hosts: string, ended: number | null) => ({
  job: 'j1',
  started: NOW / 1000 - 700,
  hosts,
  state: ended === null ? 'running' : 'done',
  ended,
});

/** What the packs answer, by address, and what was asked of them. */
function site(answers: Record<string, Answer<unknown>> = {}, seen: number | null = null) {
  const at = NOW / 1000;
  const said: Record<string, Answer<unknown>> = {
    'slurm/api/hosts': ok({
      hosts: [
        { host: 'c001', slurm_state: 'idle', reason: '' },
        { host: 'c002', slurm_state: 'drained*', reason: '[jdoe] DIMM' },
      ],
      as_of: at - 10,
      error: null,
      refresh: 30,
    }),
    'slurm/api/jobs': ok({ jobs: [] }),
    'supervision/api/hosts': ok({
      hosts: HOSTS.map((host) => ({ host, maintenance: host === 'io01' })),
    }),
    'supervision/api/hosts/io01': ok({
      maintenance: { active: true, by: 'jdoe', reason: 'Fan' },
    }),
    ...answers,
  };
  const asked: string[] = [];
  const presence: Record<PlanPack, Presence> = { slurm: 'there', supervision: 'there' };
  const slurmSeen = vi.fn(async () => seen);
  const reader = createNodeReader({
    packs: {
      get: <T>(pack: string, path: string) => {
        asked.push(`${pack}/${path}`);
        return Promise.resolve((said[`${pack}/${path}`] ?? SILENT) as Answer<T>);
      },
      fault: () => null,
    },
    pack: (name) => presence[name],
    slurmSeen,
    now: () => NOW,
  });
  const read = (
    plan: PlanRow,
    step: StepName = 'start',
    hosts: readonly string[] = HOSTS,
    judged?: ReadonlySet<string>,
    until?: number
  ) => reader.read({ plan, step, hosts, judged, slurmUntil: plan.slurmUntil, until });
  return { read, asked, presence, slurmSeen };
}
const slurm = (changes: object) =>
  ok({
    hosts: [{ host: 'c001', slurm_state: 'idle', reason: '' }],
    as_of: NOW / 1000 - 10,
    error: null,
    refresh: 30,
    ...changes,
  });

describe('the nodes of a plan', () => {
  it('gives who holds each one, and asks who only of those in maintenance', async () => {
    const { read, asked } = site();
    const { nodeOf, isSlurm } = (await read(planOf())) as Nodes;
    expect(HOSTS.map(nodeOf)).toEqual([
      { maintenance: null, drain: null, reboot: null, down: null, refused: false, passes: false },
      {
        maintenance: null,
        drain: '[jdoe] DIMM',
        reboot: null,
        down: null,
        refused: false,
        passes: false,
      },
      {
        maintenance: { by: 'jdoe', reason: 'Fan' },
        drain: null,
        reboot: null,
        refused: false,
        down: null,
        passes: false,
      },
    ]);
    expect(HOSTS.map(isSlurm)).toEqual([true, true, false]);
    expect([...asked].sort()).toEqual([
      'slurm/api/hosts',
      'slurm/api/jobs',
      'supervision/api/hosts',
      'supervision/api/hosts/io01',
    ]);
  });

  it.each(['reboot', 'reboot*', 'reboot^'])(
    'gives the reason of a node that is "%s": its state hides the drain',
    async (state) => {
      const hosts = [
        { host: 'c001', slurm_state: state, reason: '[jdoe] DIMM' },
        { host: 'c002', slurm_state: state },
      ];
      const { read } = site({ 'slurm/api/hosts': slurm({ hosts }) });
      const { nodeOf } = (await read(planOf())) as Nodes;
      expect(nodeOf('c001')).toMatchObject({ drain: null, reboot: '[jdoe] DIMM' });
      expect(nodeOf('c002')).toMatchObject({ drain: null, reboot: '' });
    }
  );

  it.each([
    ['down*', 'Not responding', 'silent'],
    ['idle*', '[jdoe] DIMM', 'silent'],
    ['down*', undefined, 'silent'],
    ['down*', '[jdoe] DIMM', 'other'],
    ['down', 'Node unexpectedly rebooted', 'other'],
    ['drained*', '[jdoe] DIMM : Not responding', null],
    ['idle', '[jdoe] DIMM', null],
  ])('says why a node "%s" (%s) is down: %s', async (state, reason, down) => {
    const hosts = [{ host: 'c001', slurm_state: state, reason }];
    const { read } = site({ 'slurm/api/hosts': slurm({ hosts }) });
    expect(((await read(planOf())) as Nodes).nodeOf('c001').down).toBe(down);
  });

  it('reads the lists once for all the plans', async () => {
    const { read, asked } = site();
    await Promise.all([read(planOf()), read(planOf({ id: 'p-2' }))]);
    for (const list of ['slurm/api/hosts', 'supervision/api/hosts']) {
      expect(asked.filter((path) => path === list)).toHaveLength(1);
    }
  });

  it('goes over them once, however many times nodes are read', async () => {
    let looks = 0;
    const listed = <T extends object>(node: T, field: string, value: unknown) =>
      Object.defineProperty(node, field, { get: () => (looks++, value) });
    const { read } = site({
      'slurm/api/hosts': slurm({
        hosts: HOSTS.map((host) => listed({ host, reason: '' }, 'slurm_state', 'idle')),
      }),
      'supervision/api/hosts': ok({
        hosts: HOSTS.map((host) => listed({ host }, 'maintenance', false)),
      }),
    });
    await read(planOf());
    expect(looks).toBeGreaterThan(0);
    looks = 0;
    const { nodeOf } = (await read(planOf(), 'stop', ['c001'])) as Nodes;
    expect(nodeOf('c001')).toEqual({
      maintenance: null,
      drain: null,
      reboot: null,
      refused: false,
      down: null,
      passes: false,
    });
    expect(looks).toBe(0);
  });

  it.each([
    ['cannot read Slurm', slurm({ error: 'sinfo: timeout' })],
    ['has not read Slurm yet', slurm({ as_of: null })],
    ['reads Slurm no more', slurm({ as_of: NOW / 1000 - 91 })],
    ['gives a node no state', slurm({ hosts: [{ host: 'c001' }] })],
    ['gives no list', ok({ hosts: null })],
    ['refuses', { status: 404, body: { error: 'no' } }],
    ['does not answer', SILENT],
  ])('a pack that %s says nothing of the nodes', async (_, answer) => {
    const { read } = site({ 'slurm/api/hosts': answer });
    expect(await read(planOf())).toEqual({ silent: 'Slurm did not answer', pack: 'slurm' });
  });

  it.each([
    ['is not a list', ok({ jobs: null })],
    ['does not come', SILENT],
  ])('nor does one whose answer on its jobs %s', async (_, answer) => {
    const { read } = site({ 'slurm/api/jobs': answer });
    expect(await read(planOf())).toEqual({ silent: 'Slurm did not answer', pack: 'slurm' });
  });

  it('an old read of Slurm will do while a job runs, but for a drain and a resume', async () => {
    const { read } = site({
      'slurm/api/hosts': slurm({ as_of: NOW / 1000 - 600 }),
      'slurm/api/jobs': ok({ jobs: [job('c300', null)] }),
    });
    for (const step of ['start', 'probe', 'stop'] as const) {
      expect(await read(planOf(), step), step).toMatchObject({ slurmAsOf: NOW - 600_000 });
    }
    const silent = { silent: 'Slurm did not answer', pack: 'slurm' };
    for (const step of ['drain', 'resume'] as const) {
      expect(await read(planOf(), step), step).toEqual(silent);
    }
  });

  it('a job whose set nobody can read says nothing for these two while it runs', async () => {
    const answer = (step: StepName, ended: number | null) =>
      site({ 'slurm/api/jobs': ok({ jobs: [job('c[001', ended)] }) }).read(planOf(), step);
    const silent = {
      silent: "BBUI cannot read the node set of job j1, which Slurm's pack still runs",
      pack: 'slurm',
    };
    expect(await answer('drain', null)).toEqual(silent);
    expect(await answer('resume', null)).toEqual(silent);
    // It takes nothing from a start, and no node once it has ended: else no read would do until it
    // leaves the list.
    expect(await answer('start', null)).toHaveProperty('nodeOf');
    expect(await answer('drain', NOW / 1000)).toHaveProperty('nodeOf');
  });

  it('says how far back the jobs go, once there may be older ones', async () => {
    const jobs = async (count: number) => {
      const list = Array.from({ length: count }, () => job('c300', 0));
      const { read } = site({ 'slurm/api/jobs': ok({ jobs: list }) });
      return ((await read(planOf())) as Nodes).jobs.since;
    };
    expect(await jobs(49)).toBeNull();
    expect(await jobs(50)).toBe(NOW - 700_000);
  });

  it('asks who holds the hosts it is asked about, and no other', async () => {
    const { read, asked } = site();
    await read(planOf(), 'start', ['c001']);
    expect(asked).not.toContain('supervision/api/hosts/io01');
  });

  it('a read of Slurm from before the end of a job on its nodes says nothing', async () => {
    const answer = (hosts: string, ended: number) =>
      site({ 'slurm/api/jobs': ok({ jobs: [job(hosts, NOW / 1000 + ended)] }) }).read(planOf());
    expect(await answer('c[001-009]', -10)).toEqual({
      silent: 'Slurm did not answer',
      pack: 'slurm',
    });
    expect(await answer('c[001-009]', -11)).toHaveProperty('nodeOf');
    expect(await answer('c300', -5)).toHaveProperty('nodeOf');
    expect(await site().read(planOf({ slurmUntil: NOW - 10_000 }))).toHaveProperty('silent');
  });

  it.each([
    ['is not a list', ok([])],
    ['does not say who is in maintenance', ok({ hosts: [{ host: 'c001' }] })],
    ['does not come', SILENT],
  ])('a list of Supervision that %s says nothing', async (_, answer) => {
    const { read } = site({ 'supervision/api/hosts': answer });
    expect(await read(planOf())).toEqual({
      silent: 'Supervision did not answer',
      pack: 'supervision',
    });
  });

  it('names the hosts in a maintenance that nobody could read', async () => {
    const { read } = site({ 'supervision/api/hosts/io01': SILENT });
    const { unanswered } = (await read(planOf())) as Nodes;
    expect([...unanswered]).toEqual([['io01', 'Supervision did not answer']]);
  });

  it('three more hosts, far apart, say whether Supervision answers for nobody', async () => {
    const others = nodesOf(9);
    const list = ['io01', ...others].map((host) => ({ host, maintenance: host === 'io01' }));
    /** Every other host is silent, but for one. */
    const isDown = async (host: string, answer: Answer<unknown>) => {
      const { read, asked } = site({
        'supervision/api/hosts': ok({ hosts: list }),
        ...Object.fromEntries(
          list.map(({ host }) => [`supervision/api/hosts/${host}`, SILENT] as const)
        ),
        [`supervision/api/hosts/${host}`]: answer,
      });
      const nodes = (await read(planOf(), 'start', ['io01'])) as Nodes;
      return [nodes.isDown, asked.filter((path) => /hosts\/c/.test(path)).length];
    };
    expect(await isDown('c001', SILENT)).toEqual([true, 3]);
    for (const host of ['c001', 'c004', 'c007']) {
      expect(await isDown(host, ok({ maintenance: { active: false } }))).toEqual([false, 3]);
      expect(await isDown(host, { status: 404, body: { error: 'unknown' } })).toEqual([false, 3]);
    }
  });

  it('says which hosts Supervision has', async () => {
    const { read } = site({
      'supervision/api/hosts/io01': { status: 404, body: { error: 'unknown' } },
    });
    const { isSupervised } = (await read(planOf(), 'start', [...HOSTS, 'c009'])) as Nodes;
    expect([...HOSTS, 'c009'].map(isSupervised)).toEqual([true, true, false, false]);
  });

  it('reads who is in maintenance again for each resume', async () => {
    const { read, asked } = site();
    for (const step of ['stop', 'resume', 'resume'] as const) await read(planOf(), step);
    expect(asked.filter((path) => path === 'supervision/api/hosts')).toHaveLength(3);
  });

  it('reads the nodes of Slurm again for each drain and each resume, and once for the rest', async () => {
    const { read, asked } = site();
    const lists = () => asked.filter((path) => path === 'slurm/api/hosts').length;
    for (const step of ['start', 'probe', 'stop'] as const) await read(planOf(), step);
    expect(lists()).toBe(1);
    for (const step of ['drain', 'resume', 'resume'] as const) await read(planOf(), step);
    expect(lists()).toBe(4);
  });

  it('stops asking who holds the hosts once its time is over, and says which it left', async () => {
    const hosts = nodesOf(9).concat('io01');
    const detail = ok({ maintenance: { active: true, by: 'jdoe', reason: 'Fan' } });
    const { read, asked } = site({
      'supervision/api/hosts': ok({ hosts: hosts.map((host) => ({ host, maintenance: true })) }),
      ...Object.fromEntries(hosts.map((host) => [`supervision/api/hosts/${host}`, detail])),
    });
    const details = () => asked.filter((path) => path.startsWith('supervision/api/hosts/')).length;
    const { unread } = (await read(planOf({ hosts }), 'stop', hosts, undefined, NOW)) as Nodes;
    // One group at least, or nothing would ever go on.
    expect([details(), [...unread]]).toEqual([8, ['c009', 'io01']]);
    const all = (await read(planOf({ hosts }), 'stop', hosts, undefined, NOW + 1)) as Nodes;
    expect([details(), all.unread.size]).toEqual([18, 0]);
  });

  it('a host that has left Supervision since the list is in no maintenance', async () => {
    const { read } = site({
      'supervision/api/hosts/io01': { status: 404, body: { error: 'unknown' } },
    });
    const { nodeOf, unanswered } = (await read(planOf())) as Nodes;
    expect([nodeOf('io01').maintenance, unanswered.size]).toEqual([null, 0]);
  });

  it('says nothing while a pack has not been heard of, and asks nothing', async () => {
    const { read, asked, presence } = site();
    presence.supervision = 'unknown';
    expect(await read(planOf())).toEqual({
      silent: 'Supervision did not answer',
      pack: 'supervision',
      isUnproven: true,
    });
    expect(asked).toEqual([]);
  });

  it('knows that the site has Slurm once it has answered, to this server or another', async () => {
    const { read, presence, slurmSeen } = site();
    presence.slurm = 'unknown';
    slurmSeen.mockResolvedValueOnce(NOW - 60_000);
    expect(await read(planOf())).toEqual({ silent: 'Slurm did not answer', pack: 'slurm' });
    const { read: readNew, presence: unheard } = site();
    unheard.slurm = 'unknown';
    expect(await readNew(planOf())).toMatchObject({ pack: 'slurm', isUnproven: true });
    // Nor when it answered last so long ago that the site may have it no more.
    const { read: readLate, presence: gone, slurmSeen: longAgo } = site();
    gone.slurm = 'unknown';
    longAgo.mockResolvedValueOnce(NOW - 90 * 86_400_000);
    expect(await readLate(planOf())).toMatchObject({ pack: 'slurm', isUnproven: true });
  });

  it('does without a pack that the site does not have, unless the plan needs it', async () => {
    const { read, presence } = site();
    presence.slurm = 'absent';
    expect(((await read(planOf())) as Nodes).isSlurm('c001')).toBe(false);
    const silent = { silent: 'Slurm did not answer', pack: 'slurm' };
    expect(await read(planOf({ drained: ['c001'] }))).toEqual(silent);
    expect(await read(planOf({ step: { name: 'drain', at: NOW } }))).toEqual(silent);
    expect(await read(planOf({ kind: 'drain' }))).toEqual(silent);
    presence.slurm = 'there';
    presence.supervision = 'absent';
    expect(await read(planOf({ kind: 'drain' }))).toHaveProperty('nodeOf');
    expect(await read(planOf())).toEqual({
      silent: 'Supervision did not answer',
      pack: 'supervision',
    });
  });

  describe('without Slurm', () => {
    const DAY = 86_400_000;
    const without = (seen: number | null) => {
      const played = site({}, seen);
      played.presence.slurm = 'absent';
      return played;
    };

    it('a pack that answered less than 7 days ago is silent for a drain and a start', async () => {
      const seen = Date.UTC(2026, 11, 27, 14, 5, 59);
      const { read, asked, slurmSeen } = without(seen);
      const silent = {
        silent:
          "Slurm's pack is not found, though it answered on 2026-12-27 14:05 UTC: put it back, " +
          'or wait until 2027-01-03 14:05 UTC if the site no longer has Slurm',
        pack: 'slurm',
      };
      expect(await read(planOf(), 'drain')).toEqual(silent);
      expect(await read(planOf({ id: 'p-2', drainRan: true }), 'start')).toEqual(silent);
      expect(asked).toEqual([]);
      // Once for all the plans of a tick.
      expect(slurmSeen).toHaveBeenCalledTimes(1);
    });

    it.each([
      ['never', null, true],
      ['7 days ago', NOW - 7 * DAY, true],
      ['1 ms less than 7 days ago', NOW - 7 * DAY + 1, false],
      // From a clock that was ahead.
      ['in 7 days', NOW + 7 * DAY, true],
      ['in 1 ms less than 7 days', NOW + 7 * DAY - 1, false],
    ])('one that answered %s: the site does without it, %s', async (_, seen, isAbsent) => {
      const { read } = without(seen);
      expect(await read(planOf())).toHaveProperty(isAbsent ? 'nodeOf' : 'silent');
    });

    it('nor does it hold a plan that takes no node any more', async () => {
      const { read } = without(NOW - DAY);
      for (const state of ['running', 'cancelled'] as const) {
        expect(await read(planOf({ state })), state).toHaveProperty('nodeOf');
      }
    });

    it('asks when Slurm answered only when its pack is not there', async () => {
      const { read, slurmSeen, presence } = site({}, NOW - DAY);
      await read(planOf());
      presence.supervision = 'absent';
      await read(planOf());
      expect(slurmSeen).not.toHaveBeenCalled();
    });
  });

  describe('the last pass of a node', () => {
    const probeOf = (exit: number) => ({
      error: exit === 1,
      exit_code: exit,
      stdout: '',
      stderr: '',
    });
    /** io01 in the maintenance of the plan, or in the one of `by`. */
    const detail = (changes: object = {}, by = 'bbui') =>
      ok({
        summary: { host: 'io01', latched: false, last_probe: null },
        maintenance: { active: true, since: null, by, reason: 'PDU swap (plan p-1, alice)' },
        probes: {
          started: '2026-12-28T08:59:00Z',
          finished: '2026-12-28T08:59:30Z',
          request_id: 'j7',
          ssh: true,
          probes: { check_bmc: probeOf(0) },
        },
        ...changes,
      });
    const judge = (
      answer: Answer<unknown>,
      events: Answer<unknown> = SILENT,
      judged = ['io01']
    ) => {
      const { read, asked } = site({
        'supervision/api/hosts/io01': answer,
        'supervision/api/hosts/io01/events': events,
      });
      const nodes = read(planOf({ returning: true }), 'stop', ['io01'], new Set(judged));
      return { asked, nodes: nodes as Promise<Nodes> };
    };

    it('says whether the node may come back, and when it was', async () => {
      const { asked, nodes } = judge(detail());
      const { nodeOf, passOf } = await nodes;
      expect(nodeOf('io01').passes).toBe(true);
      expect(passOf('io01')).toEqual({ job: 'j7', startedAt: NOW - 60_000, endedAt: NOW - 30_000 });
      expect(passOf('c001')).toBeNull();
      expect(asked).not.toContain('supervision/api/hosts/io01/events');
    });

    it.each([
      ['was never made', detail({ probes: null }), ['io01']],
      ['is not asked for', detail(), []],
      ['is of a node that jdoe holds', detail({}, 'jdoe'), ['io01']],
      ['is beside an error', detail({ summary: { latched: true, last_probe: null } }), ['io01']],
    ])('lets no node back when it %s', async (_, answer, judged) => {
      const { nodeOf, unanswered } = await judge(answer, SILENT, judged).nodes;
      expect([nodeOf('io01').passes, unanswered.size]).toEqual([false, 0]);
    });

    it.each([
      ['no latch', detail({ summary: {} })],
      ['no pass', detail({ probes: undefined })],
    ])('a detail with %s is no answer', async (_, answer) => {
      const { unanswered } = await judge(answer).nodes;
      expect([...unanswered]).toEqual([['io01', 'Supervision did not answer']]);
    });

    it('needs the events when a probe could not check', async () => {
      const probes = {
        started: '2026-12-28T08:59:00Z',
        finished: '2026-12-28T08:59:30Z',
        request_id: null,
        ssh: true,
        probes: { check_bmc: probeOf(0), check_prometheus: probeOf(3) },
      };
      const answer = detail({ probes });
      expect((await judge(answer).nodes).unanswered.size).toBe(1);
      expect((await judge(answer, ok({})).nodes).unanswered.size).toBe(1);
      // Nothing drained: the return does without Slurm, which alone could say why the node was out.
      const silent = site({
        'slurm/api/hosts': SILENT,
        'supervision/api/hosts/io01': answer,
        'supervision/api/hosts/io01/events': ok({ events: [] }),
      });
      const nodes = (await silent.read(
        planOf({ returning: true }),
        'stop',
        ['io01'],
        new Set(['io01'])
      )) as Nodes;
      expect([nodes.nodeOf('io01').passes, nodes.unanswered.size]).toEqual([false, 0]);
      const read = await judge(answer, ok({ events: [] })).nodes;
      expect([read.nodeOf('io01').passes, read.unanswered.size]).toEqual([true, 0]);
    });
  });

  it('a return needs the packs where the plan has nodes, and no other', async () => {
    const { read, presence } = site({}, NOW - 86_400_000);
    presence.slurm = 'absent';
    const back = { state: 'running', returning: true } as const;
    expect(await read(planOf(back), 'stop')).toHaveProperty('nodeOf');
    expect(await read(planOf({ ...back, kind: 'drain' }), 'stop')).toHaveProperty('nodeOf');
    expect(await read(planOf({ ...back, drained: ['c001'] }), 'resume')).toHaveProperty('silent');
    presence.slurm = 'there';
    presence.supervision = 'absent';
    expect(await read(planOf(back), 'resume')).toHaveProperty('nodeOf');
    expect(await read(planOf({ ...back, maintained: ['io01'] }), 'resume')).toEqual({
      silent: 'Supervision did not answer',
      pack: 'supervision',
    });
    // Its drain is still open: that one closes first.
    presence.slurm = 'absent';
    const step = { name: 'drain', at: NOW } as const;
    expect(await read(planOf({ ...back, state: 'cancelled', step }), 'drain')).toHaveProperty(
      'silent'
    );
  });
});
