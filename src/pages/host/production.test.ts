import { describe, expect, it } from 'vitest';
import type { ActionJob, Host, LogbookEntry } from '../../data/model';
import { hostFixture, storeUnread, type WholeInput } from '../../data/fixtures/hosts';
import {
  nextRunMove,
  RUN_JOB_LIMIT_MS,
  runStepsOf,
  TAKE_OUT_STEPS,
  type Run,
  type RunStep,
  productionSteps,
  runBlockedReason,
  stepsDone,
  stoppedAt,
  type HostInput,
  type ProductionStep,
} from './production';

type BentEntry = Omit<LogbookEntry, 'id' | 'removed'>;

/** A fixture bent where a case needs it: its notes and logbook, its last pass, its probes, its host. */
const bend = (
  input: WholeInput,
  change: {
    notes?: { text: string; by: string; at: number }[];
    logbook?: BentEntry[];
    lastProbe?: number | null;
    ok?: boolean;
    host?: Partial<Host>;
    events?: HostInput['events'];
  }
): WholeInput => {
  const { detail } = input;
  const supervision = { ...detail.supervision };
  if (change.lastProbe !== undefined) supervision.lastProbe = change.lastProbe;
  if (change.ok !== undefined) {
    supervision.probes = supervision.probes.map((p) => ({
      ...p,
      ok: change.ok!,
      output: change.ok ? '' : p.output,
    }));
  }
  const store = {
    ...detail.store,
    notes: (change.notes ?? detail.store.notes).map((n, i) => ({
      id: `n${i}`,
      hosts: [detail.host.name],
      removed: null,
      ...n,
    })),
    logbook: (change.logbook ?? detail.store.logbook).map((e, i) => ({
      id: `l${i}`,
      removed: null,
      ...e,
    })),
  };
  return {
    ...input,
    events: change.events ?? input.events,
    detail: { ...detail, supervision, store, host: { ...detail.host, ...change.host } },
  };
};

describe('productionSteps, with stepsDone', () => {
  it('a host in production has every step but the record done', () => {
    const steps = productionSteps(bend(hostFixture('c001'), { ok: true }));
    expect(steps.map((s) => `${s.id}:${s.state}`)).toEqual([
      'drain:todo',
      'record:todo',
      'probe:done',
      'ack:done',
      'endMaint:done',
      'resume:done',
    ]);
    expect(stepsDone(steps)).toBe(4);
  });

  it('reads maintenance from what Supervision says, not from its detail alone', () => {
    const mockup = hostFixture('c017-mockup');
    const said = bend(mockup, {
      ok: true,
      host: { latched: false, packs: { ...mockup.detail.host.packs, supervision: 'ok' } },
    });
    expect(productionSteps(said).find((s) => s.id === 'endMaint')?.state).toBe('done');
  });

  it('io01 counts four steps; the mockup c017 counts "1 of 6"', () => {
    const io01 = productionSteps(hostFixture('io01'));
    expect(io01.map((s) => s.id)).toEqual(['record', 'probe', 'ack', 'endMaint']);
    expect(io01.some((s) => s.id === 'resume')).toBe(false);
    const mockup = productionSteps(hostFixture('c017-mockup'));
    expect(`${stepsDone(mockup)} of ${mockup.length}`).toBe('1 of 6');
  });
});

describe('runBlockedReason', () => {
  it('says why the run cannot start, in the spec order', () => {
    const steps = productionSteps(hostFixture('c017-mockup'));
    expect(runBlockedReason(steps, false)).toBe('Write down what was done first (step 2).');
    // Outside Slurm the record is step 1.
    expect(runBlockedReason(productionSteps(hostFixture('io01')), false)).toBe(
      'Write down what was done first (step 1).'
    );
    const t = Date.now();
    const noted = productionSteps(
      bend(hostFixture('c017-mockup'), {
        notes: [{ text: 'fixed', by: 'a', at: t }],
        ok: true,
        lastProbe: t + 1,
      })
    );
    expect(runBlockedReason(noted, false)).toBeNull();
    expect(runBlockedReason(noted, true)).toBe('Taking out of production is still running.');
    // A note written now does step 1: with no start time, only a recent one counts.
    const staleSlurm = hostFixture('stale-slurm');
    const stale = productionSteps(
      bend(staleSlurm, { notes: [{ text: 'x', by: 'a', at: staleSlurm.now }] })
    );
    expect(runBlockedReason(stale, false)).toBe(
      'Slurm has no fresh data: the steps cannot be checked.'
    );
  });

  it('names the store when it has not said whether a record was written', () => {
    const steps = productionSteps(storeUnread(hostFixture('c017-mockup')));
    expect(runBlockedReason(steps, false)).toBe(
      "BBUI's store has no fresh data: the steps cannot be checked."
    );
  });

  it('says nothing of a record step that is not there', () => {
    const input = hostFixture('c017-mockup');
    const steps = productionSteps({ ...input, detail: { ...input.detail, store: null } });
    expect(runBlockedReason(steps, false)).toBeNull();
    expect(runBlockedReason(steps, true)).toBe('Taking out of production is still running.');
  });
});

describe('the run reducer', () => {
  const when = (t: number) => `t${t}`;
  const REFRESH = { supervision: 30, slurm: 60 };
  const step = (id: RunStep['id'], number: number, over: Partial<RunStep> = {}): RunStep => ({
    id,
    number,
    pack: id === 'resume' ? 'slurm' : 'supervision',
    after: 'state',
    done: false,
    stop: null,
    ...over,
  });
  const back = (...over: Partial<RunStep>[]): RunStep[] => [
    step('probe', 2, over[0]),
    step('ack', 3, over[1]),
    step('endMaint', 4, over[2]),
    step('resume', 5, over[3]),
  ];
  const run = (over: Partial<Run> = {}): Run => ({
    kind: 'back',
    ids: ['probe', 'ack', 'endMaint', 'resume'],
    index: 0,
    job: null,
    stopping: false,
    ...over,
  });
  const job = (over: Partial<ActionJob> = {}): ActionJob => ({
    id: 'j1',
    pack: 'supervision',
    action: 'probe',
    hosts: ['c017'],
    by: 'op',
    reason: '',
    state: 'running',
    started: 1000,
    ended: null,
    done: 0,
    results: {},
    ...over,
  });
  const sent = { id: 'j1', sentAt: 1000 };
  const move = (r: Run, steps: readonly RunStep[], jobs: ActionJob[], now = 2000) =>
    nextRunMove(r, steps, jobs, now, REFRESH);

  it('sends the steps in order', () => {
    expect(move(run(), back(), [])).toEqual({ move: 'send', step: 'probe' });
    expect(move(run({ index: 2 }), back(), [])).toEqual({ move: 'send', step: 'endMaint' });
  });

  it("after a 'state' step, waits for the state even when the job succeeded", () => {
    const done = job({ state: 'success', ended: 1500 });
    expect(move(run({ job: sent }), back(), [done], 2000)).toEqual({ move: 'wait' });
  });

  it("after a 'job' step, goes on as soon as the job succeeds", () => {
    const steps = [step('drain', 1, { pack: 'slurm', after: 'job' })];
    const ok = job({ pack: 'slurm', action: 'drain', state: 'success', ended: 1500 });
    expect(
      move(run({ kind: 'takeOut', ids: ['drain', 'maintStart'], job: sent }), steps, [ok])
    ).toEqual({
      move: 'advance',
    });
    expect(
      move(run({ kind: 'takeOut', ids: ['drain'], job: sent }), steps, [
        { ...ok, state: 'running' },
      ])
    ).toEqual({ move: 'wait' });
  });

  it('stops on a failed job with the result of the host, and names the failing checks for Probe now', () => {
    const failed = job({
      state: 'failed',
      ended: 1500,
      results: { c017: { ok: false, detail: 'ssh: connection refused' } },
    });
    expect(move(run({ job: sent }), back(), [failed])).toEqual({
      move: 'stop',
      message: 'Stopped at step 2: ssh: connection refused',
    });
    const fx = hostFixture('c017-mockup');
    const fromFixture = runStepsOf(productionSteps(fx), when);
    expect(fromFixture.find((s) => s.id === 'probe')).toMatchObject({
      failing: ['Kernel errors (dmesg)'],
    });
    const probeFailed = job({
      state: 'failed',
      ended: 1500,
      results: { c017: { ok: false, detail: 'failed: ssh_check_dmesg_errors' } },
    });
    expect(move(run({ job: sent }), fromFixture, [probeFailed])).toEqual({
      move: 'stop',
      message: 'Stopped at step 3: Kernel errors (dmesg) still fails.',
    });
    const two = back({ failing: ['Kernel errors (dmesg)', 'Disk (disk)'] });
    expect(move(run({ job: sent }), two, [probeFailed])).toMatchObject({
      message: 'Stopped at step 2: Kernel errors (dmesg) and Disk (disk) still fail.',
    });
  });

  it('falls back to "<name> failed." when the job has no result for the host', () => {
    const failed = job({ state: 'failed', ended: 1500 });
    expect(move(run({ job: sent }), back(), [failed])).toEqual({
      move: 'stop',
      message: 'Stopped at step 2: Probe now failed.',
    });
  });

  it('a step missing from the list advances', () => {
    expect(move(run({ index: 3 }), back().slice(0, 3), [])).toEqual({ move: 'advance' });
  });

  it('Stop with nothing sent at the first step says so', () => {
    expect(move(run({ stopping: true }), back(), [])).toEqual({
      move: 'stop',
      message: 'Stopped by you.',
    });
  });

  it('a succeeded probe job whose checks still fail waits, then says Supervision does not show it', () => {
    const ok = job({ state: 'success', ended: 1500 });
    const failing = back({ failing: ['Kernel errors (dmesg)'] });
    expect(move(run({ job: sent }), failing, [ok], 1500 + 3 * 30_000 + 1)).toEqual({
      move: 'stop',
      message: 'Stopped at step 2: The job succeeded, but Supervision does not show it yet.',
    });
  });

  it('stops at a probe that could not check, once the pass of the job is there', () => {
    const { supervision } = hostFixture('c017').detail;
    const skipped = { ...supervision.probes[0]!, ok: null, notChecked: true };
    const at = 1400;
    const todo: ProductionStep = {
      id: 'probe',
      state: 'todo',
      notChecked: { probes: [skipped], at },
    };
    const hint = 'SSH reachable stopped this host, and the last pass did not check it.';
    const steps = (over: Partial<ProductionStep> = {}) => runStepsOf([{ ...todo, ...over }], when);
    const ok = job({ state: 'success', ended: 1500 });
    expect(move(run({ job: sent }), steps({ hint }), [ok])).toEqual({
      move: 'stop',
      message: `Stopped at step 1: ${hint}`,
    });
    expect(move(run({ job: sent }), steps(), [ok])).toEqual({
      move: 'stop',
      message: 'Stopped at step 1: SSH reachable was not checked.',
    });
    // The pass before the job: Supervision has not shown this one yet.
    const before = { notChecked: { probes: [skipped], at: 999 } };
    expect(move(run({ job: sent }), steps(before), [ok])).toEqual({ move: 'wait' });
    // The host's events have not been read: they say why, or that the step is done.
    const unread = steps({ notChecked: { probes: [skipped], at, eventsUnread: true } });
    expect(move(run({ job: sent }), unread, [ok])).toEqual({ move: 'wait' });
    const limit = 1500 + 3 * REFRESH.supervision * 1000;
    expect(move(run({ job: sent }), unread, [ok], limit)).toEqual({ move: 'wait' });
    expect(move(run({ job: sent }), unread, [ok], limit + 1)).toEqual({
      move: 'stop',
      message: 'Stopped at step 1: SSH reachable was not checked.',
    });
    expect(move(run(), steps({ hint }), [])).toEqual({ move: 'send', step: 'probe' });
    expect(move(run({ job: sent }), steps({ state: 'done' }), [ok])).toEqual({ move: 'advance' });
  });

  it('runStepsOf carries a blocked step reason and a stale step through the spec sentence', () => {
    const blocked = runStepsOf(productionSteps(hostFixture('c017-mockup')), when);
    expect(blocked.find((s) => s.id === 'ack')).toMatchObject({
      stop: 'Probes still fail: acknowledge once they pass.',
    });
    const stale = runStepsOf(productionSteps(hostFixture('stale-slurm')), when);
    const resume = stale.find((s) => s.id === 'resume')!;
    expect(resume.stop).toMatch(/^No fresh data from Slurm since /);
    expect(move(run({ ids: ['resume'], index: 0 }), stale, [])).toMatchObject({
      move: 'stop',
      message: expect.stringContaining('Stopped at step 6: No fresh data from Slurm since'),
    });
    const never = runStepsOf(productionSteps(hostFixture('never-slurm')), when);
    expect(never.find((s) => s.id === 'resume')?.stop).toBe('No data yet from Slurm');
  });

  it("stops three refresh periods after a 'state' step's job succeeded with no change, and never for a 'job' step", () => {
    const slurmJob = job({ pack: 'slurm', action: 'resume', state: 'success', ended: 10_000 });
    const r = run({ index: 3, job: sent });
    expect(move(r, back(), [slurmJob], 10_000 + 3 * 60_000)).toEqual({ move: 'wait' });
    expect(move(r, back(), [slurmJob], 10_000 + 3 * 60_000 + 1)).toEqual({
      move: 'stop',
      message: 'Stopped at step 5: The job succeeded, but Slurm does not show it yet.',
    });
    const jobStep = back({}, {}, {}, { after: 'job' });
    expect(move(r, jobStep, [slurmJob], 10_000 + 99 * 60_000)).toEqual({ move: 'advance' });
  });

  it('waits for the slurmd of the node it resumed, then stops if Slurm sets the node down', () => {
    const resuming = back({}, {}, {}, { stop: 'Waiting for its slurmd to answer.', waits: true });
    const slurmJob = job({ pack: 'slurm', action: 'resume', state: 'success', ended: 10_000 });
    const after = run({ index: 3, job: sent });
    expect(move(after, resuming, [slurmJob], 10_000 + 5 * 60_000)).toEqual({ move: 'wait' });
    expect(move(after, back(), [slurmJob], 10_000 + 6 * 60_000)).toEqual({
      move: 'stop',
      message: 'Stopped at step 5: The job succeeded, but Slurm does not show it yet.',
    });
  });

  it('stops at a node somebody else just resumed: waiting would end in a second resume', () => {
    const resuming = back({}, {}, {}, { stop: 'Waiting for its slurmd to answer.', waits: true });
    expect(move(run({ index: 3 }), resuming, [])).toEqual({
      move: 'stop',
      message: 'Stopped at step 5: Waiting for its slurmd to answer.',
    });
  });

  it('stops on a job running for two minutes', () => {
    const running = job();
    expect(move(run({ job: sent }), back(), [running], 1000 + RUN_JOB_LIMIT_MS - 1)).toEqual({
      move: 'wait',
    });
    expect(move(run({ job: sent }), back(), [running], 1000 + RUN_JOB_LIMIT_MS)).toEqual({
      move: 'stop',
      message:
        'Stopped at step 2: Probe now is still running after 2 minutes: the run stops, the job goes on.',
    });
  });

  it('ends done', () => {
    expect(move(run({ index: 4 }), back(), [])).toEqual({ move: 'done' });
    expect(move(run({ kind: 'takeOut', ids: [], index: 0 }), [], [])).toEqual({ move: 'done' });
  });

  it('Stop ends after the step in flight', () => {
    const r = run({ job: sent, stopping: true });
    expect(move(r, back(), [job()])).toEqual({ move: 'wait' });
    expect(move(r, back(), [job({ state: 'success', ended: 1500 })])).toEqual({
      move: 'stop',
      message: 'Stopped by you after Probe now.',
    });
    expect(
      move(run({ stopping: true, index: 1 }), back({ done: true }, { done: false }), [])
    ).toEqual({
      move: 'stop',
      message: 'Stopped by you after Probe now.',
    });
  });

  it("take-out sends Start maintenance on the drain job's success, before Slurm shows the drain", () => {
    expect(TAKE_OUT_STEPS.map((s) => [s.id, s.pack, s.after])).toEqual([
      ['drain', 'slurm', 'job'],
      ['maintStart', 'supervision', 'job'],
    ]);
    const take = run({ kind: 'takeOut', ids: ['drain', 'maintStart'], job: sent });
    const drained = job({ pack: 'slurm', action: 'drain', state: 'success', ended: 1500 });
    expect(move(take, TAKE_OUT_STEPS, [drained])).toEqual({ move: 'advance' });
    expect(move({ ...take, index: 1, job: null }, TAKE_OUT_STEPS, [drained])).toEqual({
      move: 'send',
      step: 'maintStart',
    });
    const failed = job({
      pack: 'slurm',
      action: 'drain',
      state: 'failed',
      ended: 1500,
      results: { c017: { ok: false, detail: 'Invalid node name' } },
    });
    expect(move(take, TAKE_OUT_STEPS, [failed])).toEqual({
      move: 'stop',
      message: 'Stopped at Drain: Invalid node name',
    });
  });

  it('a job no longer listed stops the run', () => {
    expect(move(run({ job: sent }), back(), [])).toEqual({
      move: 'stop',
      message: 'Stopped at step 2: Lost track of Probe now: its job is no longer listed.',
    });
    expect(move(run({ job: sent }), back(), [job({ id: 'other' })])).toMatchObject({
      move: 'stop',
    });
  });

  it("skips a step already done, and counts a 'state' step done though its job failed", () => {
    expect(move(run(), back({ done: true }), [])).toEqual({ move: 'advance' });
    const failed = job({
      state: 'failed',
      ended: 1500,
      results: { c017: { ok: false, detail: 'x' } },
    });
    expect(move(run({ job: sent }), back({ done: true }), [failed])).toEqual({ move: 'advance' });
    // Its job gone, a done step says nothing of the run's work: after the Director's Reset
    // cluster, a fresh c211 reads Probe now done, and the run must not go on to End maintenance.
    expect(move(run({ job: sent }), back({ done: true }), [])).toEqual({
      move: 'stop',
      message: 'Stopped at step 2: Lost track of Probe now: its job is no longer listed.',
    });
  });

  it('words a stop by where the run was: the step number back, the action name out', () => {
    const busy = 'Already in a running job, wait for its end: c211';
    expect(stoppedAt('back', { id: 'resume', number: 5 }, busy)).toBe(`Stopped at step 5: ${busy}`);
    expect(stoppedAt('takeOut', { id: 'drain', number: 1 }, 'Invalid node name')).toBe(
      'Stopped at Drain: Invalid node name'
    );
  });

  it('a blocked step stops with its reason', () => {
    const steps = back({}, { stop: 'Probes still fail: acknowledge once they pass.' });
    expect(move(run({ index: 1 }), steps, [])).toEqual({
      move: 'stop',
      message: 'Stopped at step 3: Probes still fail: acknowledge once they pass.',
    });
  });

  it('builds the run steps from the production steps', () => {
    const steps = runStepsOf(productionSteps(hostFixture('c017')), when);
    expect(steps.map((s) => s.id)).toEqual(['drain', 'probe', 'ack', 'endMaint', 'resume']);
    expect(steps.map((s) => s.number)).toEqual([1, 3, 4, 5, 6]);
    expect(steps.every((s) => s.after === 'state')).toBe(true);
    expect(steps.map((s) => s.pack)).toEqual([
      'slurm',
      'supervision',
      'supervision',
      'supervision',
      'slurm',
    ]);
  });
});
