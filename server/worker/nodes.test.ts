import { describe, expect, it, vi } from 'vitest';
import { newPlan } from '../../src/store/plans';
import type { PlanRow } from '../db/repository';
import { planInput } from '../testing/cluster';
import { createNodeReader, type Nodes } from './nodes';
import type { Answer } from './packs';
import type { PlanPack, Presence } from './reads';
import type { TakeOut } from './under';

const NOW = Date.UTC(2026, 11, 28, 9);
const HOSTS = ['c001', 'c002', 'io01'];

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
  const read = (plan: PlanRow, step: TakeOut = 'start', hosts: readonly string[] = HOSTS) =>
    reader.read({ plan, step, hosts, slurmUntil: plan.slurmUntil });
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
      { maintenance: null, drain: null, passes: false },
      { maintenance: null, drain: '[jdoe] DIMM', passes: false },
      { maintenance: { by: 'jdoe', reason: 'Fan' }, drain: null, passes: false },
    ]);
    expect(HOSTS.map(isSlurm)).toEqual([true, true, false]);
    expect([...asked].sort()).toEqual([
      'slurm/api/hosts',
      'slurm/api/jobs',
      'supervision/api/hosts',
      'supervision/api/hosts/io01',
    ]);
  });

  it('reads the lists once for all the plans', async () => {
    const { read, asked } = site();
    await Promise.all([read(planOf()), read(planOf({ id: 'p-2' }))]);
    for (const list of ['slurm/api/hosts', 'supervision/api/hosts']) {
      expect(asked.filter((path) => path === list)).toHaveLength(1);
    }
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

  it('an old read of Slurm will do for a start while a job runs, and never for a drain', async () => {
    const { read } = site({
      'slurm/api/hosts': slurm({ as_of: NOW / 1000 - 600 }),
      'slurm/api/jobs': ok({ jobs: [job('c300', null)] }),
    });
    expect(await read(planOf(), 'start')).toMatchObject({ slurmAsOf: NOW - 600_000 });
    expect(await read(planOf(), 'drain')).toEqual({
      silent: 'Slurm did not answer',
      pack: 'slurm',
    });
  });

  it('a job whose set nobody can read says nothing for a drain while it runs', async () => {
    const answer = (step: TakeOut, ended: number | null) =>
      site({ 'slurm/api/jobs': ok({ jobs: [job('c[001', ended)] }) }).read(planOf(), step);
    expect(await answer('drain', null)).toEqual({
      silent: "BBUI cannot read the node set of job j1, which Slurm's pack still runs",
      pack: 'slurm',
    });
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
    });
    expect(asked).toEqual([]);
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
});
