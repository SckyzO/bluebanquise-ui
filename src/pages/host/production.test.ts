import { describe, expect, it } from 'vitest';
import type { ActionJob, Host, LogbookEntry } from '../../data/model';
import { hostFixture } from './fixtures/hosts';
import {
  latchedAt,
  nextRunMove,
  RUN_JOB_LIMIT_MS,
  runStepsOf,
  TAKE_OUT_STEPS,
  type Run,
  type RunStep,
  leftProductionAt,
  noFreshData,
  productionFacts,
  productionOf,
  productionRecord,
  productionSteps,
  runBlockedReason,
  slurmReasonParts,
  stepsDone,
  stoppedAt,
  type HostInput,
} from './production';

const of = (name: Parameters<typeof hostFixture>[0], on?: string) =>
  productionOf(hostFixture(name, on));

/** A fixture whose host says what `host` changes, with the fixture's own read times. */
const withHost = (name: Parameters<typeof hostFixture>[0], host: Partial<Host>) => {
  const input = hostFixture(name);
  return { ...input, detail: { ...input.detail, host: { ...input.detail.host, ...host } } };
};

describe('productionOf', () => {
  it('counts what the Actions menu has an item for', () => {
    expect(of('c017')).toEqual({ state: 'out', toHandle: 2 });
    expect(of('c017-mockup')).toEqual({ state: 'out', toHandle: 3 });
    expect(of('c098')).toEqual({ state: 'out', toHandle: 1 });
    expect(of('g013')).toEqual({ state: 'out', toHandle: 2 });
    expect(of('c211')).toEqual({ state: 'out', toHandle: 2 });
    expect(of('c212')).toEqual({ state: 'out', toHandle: 2 });
    expect(of('io01')).toEqual({ state: 'out', toHandle: 1 });
  });

  it('puts a healthy host in production', () => {
    expect(of('c001')).toEqual({ state: 'in' });
  });

  it('says unknown, and which pack, when a needed pack is stale or never answered', () => {
    expect(of('stale-slurm')).toEqual({ state: 'unknown', pack: 'slurm' });
    expect(of('never-probed')).toEqual({ state: 'unknown', pack: 'supervision' });
  });

  it('says unknown for Slurm when Slurm never answered, never In production', () => {
    expect(of('never-slurm')).toEqual({ state: 'unknown', pack: 'slurm' });
  });

  it('counts nothing for a Supervision that never answered: c017 is out with its drain only', () => {
    expect(of('never-supervision', 'c017')).toEqual({ state: 'out', toHandle: 1 });
  });

  it('keeps an acknowledged host that still fails out of production, with nothing to handle', () => {
    const input = withHost('c001', {
      packs: { supervision: 'error', operation: 'ok', slurm: 'ok' },
      latched: false,
    });
    expect(productionOf(input)).toEqual({ state: 'out', toHandle: 0 });
  });

  it('does not count a drain it cannot trust: c017 with stale Slurm is out with 1', () => {
    const input = withHost('c017', {
      packs: { supervision: 'error', operation: 'ok', slurm: 'unknown' },
    });
    expect(productionOf(input)).toEqual({ state: 'out', toHandle: 1 });
  });

  it('ignores Operation and a host that is not a Slurm node', () => {
    const input = withHost('io01', { packs: { supervision: 'ok', operation: 'unknown' } });
    expect(productionOf(input)).toEqual({ state: 'in' });
  });
});

describe('noFreshData', () => {
  const when = () => '10:02 UTC';

  it('says it as a sentence, for the pill and the State card', () => {
    expect(noFreshData('supervision', null, when)).toBe('Never probed');
    expect(noFreshData('supervision', 1, when)).toBe(
      'No fresh data from Supervision, last pass at 10:02 UTC'
    );
    expect(noFreshData('slurm', null, when)).toBe('No data yet from Slurm');
    expect(noFreshData('operation', 1, when)).toBe('No fresh data from Operation since 10:02 UTC');
  });

  it("says it pack first, for the band's titles", () => {
    expect(noFreshData('supervision', null, when, 'title')).toBe('Supervision: never probed');
    expect(noFreshData('supervision', 1, when, 'title')).toBe(
      'Supervision: no fresh data, last pass at 10:02 UTC'
    );
    expect(noFreshData('operation', null, when, 'title')).toBe('Operation: no data yet');
    expect(noFreshData('slurm', 1, when, 'title')).toBe('Slurm: no fresh data since 10:02 UTC');
  });
});

type BentEntry = Omit<LogbookEntry, 'id'>;

/** A fixture bent where a case needs it: its notes and logbook, its last pass, its probes, its host. */
const bend = (
  input: HostInput,
  change: {
    notes?: { text: string; by: string; at: number }[];
    logbook?: BentEntry[];
    lastProbe?: number | null;
    ok?: boolean;
    host?: Partial<Host>;
    events?: HostInput['events'];
  }
): HostInput => {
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
      ...n,
    })),
    logbook: (change.logbook ?? detail.store.logbook).map((e, i) => ({ id: `l${i}`, ...e })),
  };
  return {
    ...input,
    events: change.events ?? input.events,
    detail: { ...detail, supervision, store, host: { ...detail.host, ...change.host } },
  };
};

const ids = (input: HostInput) => productionSteps(input).map((s) => `${s.id}:${s.state}`);

describe('productionFacts', () => {
  it('says how the host was taken out, and suggests what is missing until step 1 is done', () => {
    const c211 = hostFixture('c211');
    expect(productionFacts(c211, productionSteps(c211)).facts).toEqual([
      { kind: 'drained', by: 'jdoe', reason: 'DIMM B2 swap', at: c211.detail.host.slurmReasonAt },
      { kind: 'maintenance', ...c211.detail.supervision.maintenance! },
    ]);
    const c145 = hostFixture('c145');
    expect(productionFacts(c145, productionSteps(c145)).facts).toEqual([
      { kind: 'down', reason: 'Not responding', at: c145.detail.host.slurmReasonAt },
    ]);
    const c017 = hostFixture('c017');
    const steps = productionSteps(c017);
    expect(productionFacts(c017, steps).suggestions).toEqual(['maintStart']);
    const taking = bend(c017, { host: { slurm: 'idle', slurmReason: '', slurmReasonAt: null } });
    expect(productionFacts(taking, productionSteps(taking)).suggestions).toEqual([
      'drain',
      'maintStart',
    ]);
    const written = bend(c017, { notes: [{ text: 'fixed', by: 'jdoe', at: Date.now() }] });
    expect(productionFacts(written, productionSteps(written)).suggestions).toEqual([]);
  });
});

describe('productionSteps', () => {
  const c017 = hostFixture('c017');

  it('counts from the earliest mark, or the newest Error event, and the start does not move', () => {
    const mockup = hostFixture('c017-mockup');
    const errorAt = mockup.events.find((e) => e.kind === 'Error')!.ts;
    const drainAt = mockup.detail.host.slurmReasonAt!;
    expect(errorAt).toBeLessThan(drainAt);
    expect(errorAt).toBeLessThan(mockup.detail.supervision.maintenance!.since);
    expect(leftProductionAt(mockup)).toBe(errorAt);
    // A note between the error and the drain counts.
    const note = { text: 'x', by: 'a', at: errorAt + 1 };
    expect(productionRecord(bend(mockup, { notes: [note] }))).toMatchObject({ text: 'x' });
    expect(productionRecord(bend(mockup, { notes: [{ ...note, at: errorAt - 1 }] }))).toBeNull();
    // Acknowledge error: the start stays on the Error event, so step 1 stays ticked.
    const acked = bend(mockup, { notes: [note], host: { latched: false } });
    expect(leftProductionAt(acked)).toBe(errorAt);
    expect(productionSteps(acked)[0]).toMatchObject({ state: 'done' });
    // Back in production, then a new error: the start moves forward and the old note is not enough.
    const back = bend(mockup, {
      notes: [note],
      host: {
        slurm: 'idle',
        slurmReason: '',
        slurmReasonAt: null,
        packs: { ...mockup.detail.host.packs, supervision: 'error', slurm: 'ok' },
      },
    });
    const again = { ...mockup.events.find((e) => e.kind === 'Error')!, id: 'e2', ts: drainAt + 10 };
    const later = bend(back, { events: [...mockup.events, again] });
    expect(leftProductionAt(later)).toBe(drainAt + 10);
    expect(productionSteps(later)[0]).toMatchObject({ state: 'todo' });
  });

  it('ignores the marks of a stale pack', () => {
    const slurm = hostFixture('stale-slurm');
    expect(slurm.detail.host.slurm).toBe('drain');
    expect(leftProductionAt(slurm)).toBeNull();
    const supervision = hostFixture('never-supervision', 'c017');
    expect(leftProductionAt(supervision)).toBe(supervision.detail.host.slurmReasonAt);
  });

  it('says no start time is known on a host that left with no mark', () => {
    const c145 = bend(hostFixture('c145'), {
      events: [],
      host: { latched: false, slurmReasonAt: null },
      // Its seeded NVMe swap would tick step 1: with no start time, any record counts.
      logbook: [],
    });
    expect(leftProductionAt(c145)).toBeNull();
    expect(productionSteps(c145)[0]).toMatchObject({
      state: 'todo',
      hint: 'No start time is known: any note or logbook entry counts.',
    });
  });

  it('step 1 is done by a note at or after the time the host left production, not an older one', () => {
    const errorAt = c017.events.find((e) => e.kind === 'Error')!.ts;
    const old = bend(c017, { notes: [{ text: 'old', by: 'jdoe', at: errorAt - 1 }] });
    expect(productionSteps(old)[0]).toMatchObject({ id: 'record', state: 'todo' });
    const at = bend(c017, {
      notes: [
        { text: 'old', by: 'jdoe', at: errorAt - 1 },
        { text: 'DIMM B2 replaced', by: 'jdoe', at: errorAt },
      ],
    });
    expect(productionSteps(at)[0]).toMatchObject({
      id: 'record',
      state: 'done',
      record: { kind: 'note', text: 'DIMM B2 replaced', by: 'jdoe', at: errorAt },
    });
  });

  it('a logbook entry after the host left production ticks step 1, as "logbook entry"', () => {
    const errorAt = c017.events.find((e) => e.kind === 'Error')!.ts;
    const entry: BentEntry = {
      text: 'Fan 3 replaced',
      part: 'Fan module',
      serial: 'FN3C017',
      ticket: null,
      by: 'mlefevre',
      at: errorAt,
    };
    const old = bend(c017, { logbook: [{ ...entry, at: errorAt - 1 }] });
    expect(productionSteps(old)[0]).toMatchObject({ id: 'record', state: 'todo' });
    expect(productionSteps(bend(c017, { logbook: [entry] }))[0]).toEqual({
      id: 'record',
      state: 'done',
      record: { kind: 'logbook', text: 'Fan 3 replaced', by: 'mlefevre', at: errorAt },
    });
    // The newest of the notes and the entries is the record, whichever kind it is.
    const note = { text: 'watching it', by: 'jdoe', at: errorAt + 1 };
    expect(productionRecord(bend(c017, { notes: [note], logbook: [entry] }))).toMatchObject({
      kind: 'note',
      text: 'watching it',
    });
    const later = { ...entry, at: errorAt + 2 };
    expect(productionRecord(bend(c017, { notes: [note], logbook: [later] }))).toMatchObject({
      kind: 'logbook',
      text: 'Fan 3 replaced',
    });
  });

  it('c211 as seeded has step 1 done by its logbook entry', () => {
    const c211 = hostFixture('c211');
    expect(c211.detail.store.notes).toEqual([]);
    expect(productionSteps(c211)[0]).toMatchObject({
      id: 'record',
      state: 'done',
      record: { kind: 'logbook', text: 'DIMM B2 replaced', by: 'jdoe' },
    });
  });

  it('keeps the newest of several records', () => {
    const t = Date.now();
    const input = bend(c017, {
      notes: [
        { text: 'first', by: 'a', at: t - 5 },
        { text: 'second', by: 'b', at: t },
      ],
    });
    expect(productionRecord(input)).toEqual({ kind: 'note', text: 'second', by: 'b', at: t });
  });

  it('with no start time known, any note or logbook entry counts, and step 1 says so', () => {
    const quiet = bend(hostFixture('c001'), { notes: [] });
    // A host in production has no start time: not a case of the card, but the rule still holds.
    expect(productionSteps(quiet)[0]).toMatchObject({
      state: 'todo',
      hint: 'No start time is known: any note or logbook entry counts.',
    });
    const noted = bend(quiet, { notes: [{ text: 'ancient', by: 'a', at: 1 }] });
    expect(productionSteps(noted)[0]).toMatchObject({ state: 'done' });
    const entry = { text: 'ancient', part: null, serial: null, ticket: null, by: 'a', at: 1 };
    const logged = bend(quiet, { logbook: [entry] });
    expect(productionSteps(logged)[0]).toMatchObject({ state: 'done' });
    expect(productionSteps(c017)[0]?.hint).toBeUndefined();
  });

  it('step 2 is done by a passing pass after the record; a newer note unticks it; the same ms does not count', () => {
    const t = Date.now();
    const base = { notes: [{ text: 'fixed', by: 'jdoe', at: t }], ok: true };
    expect(productionSteps(bend(c017, { ...base, lastProbe: t + 1 }))[1]).toMatchObject({
      id: 'probe',
      state: 'done',
    });
    expect(productionSteps(bend(c017, { ...base, lastProbe: t }))[1]?.state).toBe('todo');
    const newer = bend(c017, {
      ok: true,
      lastProbe: t + 1,
      notes: [
        { text: 'fixed', by: 'jdoe', at: t },
        { text: 'more', by: 'jdoe', at: t + 2 },
      ],
    });
    expect(productionSteps(newer)[1]?.state).toBe('todo');
    // With no record yet, a passing pass is enough.
    expect(productionSteps(bend(c017, { ok: true }))[1]?.state).toBe('done');
  });

  it('step 2 failed names its failing checks, once a pass after the record has run', () => {
    const t = Date.now();
    const failed = productionSteps(
      bend(c017, { notes: [{ text: 'tried', by: 'jdoe', at: t }], lastProbe: t + 1 })
    )[1]!;
    expect(failed.state).toBe('failed');
    expect(failed.failing?.map((p) => p.id)).toEqual(['dmesg']);
    // A pass from before the record proves nothing, whether it failed or not.
    const before = bend(c017, { notes: [{ text: 'tried', by: 'jdoe', at: t }], lastProbe: t - 1 });
    expect(productionSteps(before)[1]).toMatchObject({ state: 'todo' });
    expect(productionSteps(before)[1]?.failing).toBeUndefined();
  });

  it('steps 3 to 5 are blocked with their reasons until the steps before them are done', () => {
    const steps = productionSteps(hostFixture('c017-mockup'));
    expect(steps.map((s) => s.id)).toEqual(['record', 'probe', 'ack', 'endMaint', 'resume']);
    expect(steps.map((s) => s.state)).toEqual(['todo', 'failed', 'blocked', 'blocked', 'blocked']);
    expect(steps[2]?.blockedBy).toBe('Probes still fail: acknowledge once they pass.');
    expect(steps[3]?.blockedBy).toBe(
      'Once the probes pass and the error is acknowledged: the loop takes the host back at once.'
    );
    expect(steps[4]?.blockedBy).toBe('Once Supervision is clear.');
    // Probes pass: only the acknowledge unblocks.
    const passing = productionSteps(bend(hostFixture('c017-mockup'), { ok: true }));
    expect(passing.map((s) => s.state)).toEqual(['todo', 'done', 'todo', 'blocked', 'blocked']);
    // A step whose target holds is done, whatever the steps before it say: c211 without its
    // seeded logbook entry.
    expect(ids(bend(hostFixture('c211'), { logbook: [] }))).toEqual([
      'record:todo',
      'probe:done',
      'ack:done',
      'endMaint:todo',
      'resume:blocked',
    ]);
  });

  it('a stale pack makes its steps unknown, with since null when it never answered', () => {
    const slurm = productionSteps(hostFixture('stale-slurm'));
    expect(slurm.at(-1)).toMatchObject({ id: 'resume', state: 'unknown' });
    expect(slurm.at(-1)?.stale?.pack).toBe('slurm');
    expect(slurm.at(-1)?.stale?.since).toBeGreaterThan(0);
    expect(slurm.slice(0, 4).every((s) => s.state !== 'unknown')).toBe(true);
    const never = productionSteps(hostFixture('never-slurm'));
    expect(never.at(-1)).toMatchObject({ state: 'unknown', stale: { pack: 'slurm', since: null } });
    const probed = productionSteps(hostFixture('never-probed'));
    expect(probed.slice(1, 4).map((s) => s.state)).toEqual(['unknown', 'unknown', 'unknown']);
    expect(probed[1]?.stale).toEqual({ pack: 'supervision', since: null });
  });

  it('a Supervision that answered once is unknown from its last pass', () => {
    const input = hostFixture('c017');
    const stale = { ...input.detail.host, packs: { ...input.detail.host.packs, supervision: 'unknown' as const } };
    const steps = productionSteps({ ...input, detail: { ...input.detail, host: stale } });
    expect(steps.slice(1, 4).map((s) => s.state)).toEqual(['unknown', 'unknown', 'unknown']);
    expect(steps[1]?.stale).toEqual({ pack: 'supervision', since: input.detail.supervision.lastProbe });
    expect(input.detail.supervision.lastProbe).not.toBeNull();
  });

  it('a host in production has steps 2 to 5 done', () => {
    const steps = productionSteps(bend(hostFixture('c001'), { ok: true }));
    expect(steps.map((s) => s.state)).toEqual(['todo', 'done', 'done', 'done', 'done']);
    expect(stepsDone(steps)).toBe(4);
  });

  it('a stale Slurm gives a non-Slurm node a fifth step, unknown and never answered', () => {
    const steps = productionSteps(hostFixture('never-slurm', 'io01'));
    expect(steps).toHaveLength(5);
    expect(steps[4]).toMatchObject({ id: 'resume', state: 'unknown', stale: { pack: 'slurm', since: null } });
  });

  it('reads maintenance from what Supervision says, not from its detail alone', () => {
    const mockup = hostFixture('c017-mockup');
    const said = bend(mockup, { ok: true, host: { latched: false, packs: { ...mockup.detail.host.packs, supervision: 'ok' } } });
    expect(productionSteps(said)[3]?.state).toBe('done');
    expect(productionFacts(said, productionSteps(said)).facts.map((f) => f.kind)).toEqual(['drained']);
    expect(productionFacts(said, productionSteps(said)).suggestions).toEqual(['maintStart']);
  });

  it('io01 counts four steps; the mockup c017 counts "0 of 5"', () => {
    const io01 = productionSteps(hostFixture('io01'));
    expect(io01.map((s) => s.id)).toEqual(['record', 'probe', 'ack', 'endMaint']);
    expect(io01.some((s) => s.id === 'resume')).toBe(false);
    const mockup = productionSteps(hostFixture('c017-mockup'));
    expect(`${stepsDone(mockup)} of ${mockup.length}`).toBe('0 of 5');
  });
});

describe('runBlockedReason', () => {
  it('says why the run cannot start, in the spec order', () => {
    const steps = productionSteps(hostFixture('c017-mockup'));
    expect(runBlockedReason(steps, false)).toBe('Write down what was done first (step 1).');
    const t = Date.now();
    const noted = productionSteps(
      bend(hostFixture('c017-mockup'), { notes: [{ text: 'fixed', by: 'a', at: t }], ok: true, lastProbe: t + 1 })
    );
    expect(runBlockedReason(noted, false)).toBeNull();
    expect(runBlockedReason(noted, true)).toBe('Taking out of production is still running.');
    const stale = productionSteps(
      bend(hostFixture('stale-slurm'), { notes: [{ text: 'x', by: 'a', at: 1 }] })
    );
    expect(runBlockedReason(stale, false)).toBe(
      'Slurm has no fresh data: the steps cannot be checked.'
    );
  });
});

describe('slurmReasonParts and latchedAt', () => {
  it('reads who wrote a Slurm reason', () => {
    expect(slurmReasonParts('[mlefevre] disk swap')).toEqual({ by: 'mlefevre', reason: 'disk swap' });
    expect(slurmReasonParts('Not responding')).toEqual({ by: null, reason: 'Not responding' });
  });

  it('latchedAt is the newest Supervision error, null with none', () => {
    const input = hostFixture('c017');
    const errors = input.events.filter((e) => e.kind === 'Error' && e.src === 'supervision');
    expect(errors.length).toBeGreaterThan(0);
    expect(latchedAt(input.events)).toBe(Math.max(...errors.map((e) => e.ts)));
    expect(latchedAt([])).toBeNull();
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
    expect(move(run({ kind: 'takeOut', ids: ['drain', 'maintStart'], job: sent }), steps, [ok])).toEqual({
      move: 'advance',
    });
    expect(
      move(run({ kind: 'takeOut', ids: ['drain'], job: sent }), steps, [{ ...ok, state: 'running' }])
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
    expect(fromFixture[0]).toMatchObject({ id: 'probe', failing: ['Kernel errors (dmesg)'] });
    const probeFailed = job({
      state: 'failed',
      ended: 1500,
      results: { c017: { ok: false, detail: 'failed: dmesg' } },
    });
    expect(move(run({ job: sent }), fromFixture, [probeFailed])).toEqual({
      move: 'stop',
      message: 'Stopped at step 2: Kernel errors (dmesg) still fails.',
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

  it('runStepsOf carries a blocked step reason and a stale step through the spec sentence', () => {
    const blocked = runStepsOf(productionSteps(hostFixture('c017-mockup')), when);
    expect(blocked[1]).toMatchObject({
      id: 'ack',
      stop: 'Probes still fail: acknowledge once they pass.',
    });
    const stale = runStepsOf(productionSteps(hostFixture('stale-slurm')), when);
    const resume = stale.find((s) => s.id === 'resume')!;
    expect(resume.stop).toMatch(/^No fresh data from Slurm since /);
    expect(move(run({ ids: ['resume'], index: 0 }), stale, [])).toMatchObject({
      move: 'stop',
      message: expect.stringContaining('Stopped at step 5: No fresh data from Slurm since'),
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

  it('stops on a job running for two minutes', () => {
    const running = job();
    expect(move(run({ job: sent }), back(), [running], 1000 + RUN_JOB_LIMIT_MS - 1)).toEqual({
      move: 'wait',
    });
    expect(move(run({ job: sent }), back(), [running], 1000 + RUN_JOB_LIMIT_MS)).toEqual({
      move: 'stop',
      message: 'Stopped at step 2: Probe now is still running after 2 minutes: the run stops, the job goes on.',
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
    expect(move(run({ stopping: true, index: 1 }), back({ done: true }, { done: false }), [])).toEqual({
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
    expect(move(run({ job: sent }), back(), [job({ id: 'other' })])).toMatchObject({ move: 'stop' });
  });

  it("skips a step already done, and counts a 'state' step done though its job failed", () => {
    expect(move(run(), back({ done: true }), [])).toEqual({ move: 'advance' });
    const failed = job({ state: 'failed', ended: 1500, results: { c017: { ok: false, detail: 'x' } } });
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

  it('builds the steps 2 to 5 from the production steps', () => {
    const steps = runStepsOf(productionSteps(hostFixture('c017')), when);
    expect(steps.map((s) => s.id)).toEqual(['probe', 'ack', 'endMaint', 'resume']);
    expect(steps.map((s) => s.number)).toEqual([2, 3, 4, 5]);
    expect(steps.every((s) => s.after === 'state')).toBe(true);
    expect(steps.map((s) => s.pack)).toEqual(['supervision', 'supervision', 'supervision', 'slurm']);
  });
});
