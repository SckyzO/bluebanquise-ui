import { describe, expect, it } from 'vitest';
import {
  cancelRefusal,
  dueStep,
  endedNow,
  endRefusal,
  finishOf,
  heldBySupervision,
  nextMove,
  noted,
  passes,
  PLAN_ID,
  startedNow,
  startRefusal,
  stepTargets,
  toEndMaintenance,
  toResume,
  type PassFacts,
  type PlanNode,
  type StorePlan,
} from './plans';

// p-7 by alice, on c1 to c4: it drains at 10, starts at 20 and ends at 30. Scheduled, nothing run.
const plan = (change: Partial<StorePlan> = {}): StorePlan => ({
  id: 'p-7',
  kind: 'maintenance',
  hosts: ['c1', 'c2', 'c3', 'c4'],
  reason: 'PDU swap',
  drainAt: 10,
  startsAt: 20,
  endsAt: 30,
  assignee: 'jdoe',
  by: 'alice',
  createdAt: 0,
  state: 'scheduled',
  held: [],
  cancelledAt: null,
  returning: false,
  drainRan: false,
  drained: [],
  maintained: [],
  failed: [],
  ...change,
});

// A node out of maintenance, not drained, its checks passing, unless told otherwise.
const node = (change: Partial<PlanNode> = {}): PlanNode => ({
  maintenance: null,
  drain: null,
  passes: true,
  ...change,
});

const nodesOf = (nodes: Record<string, PlanNode>) => (name: string) => nodes[name];

// How p-7's steps sign, and what they leave on a node.
const SIGNED = 'PDU swap (plan p-7, alice)';
const PLAN_MAINTENANCE = { by: 'bbui', reason: SIGNED };
const PLAN_DRAIN = `[bbui] ${SIGNED}`;
const JDOE_MAINTENANCE = { by: 'jdoe', reason: 'Disk swap' };

describe('the step due', () => {
  it('a scheduled plan drains from its drain time, then starts from its start', () => {
    expect(dueStep(plan(), 9)).toBeNull();
    expect(dueStep(plan(), 10)).toBe('drain');
    const drained = plan({ drainRan: true });
    expect(dueStep(drained, 19)).toBeNull();
    expect(dueStep(drained, 20)).toBe('start');
  });

  it('drains first when the drain and the start fall at the same time', () => {
    const together = plan({ drainAt: 20, startsAt: 20 });
    expect(dueStep(together, 20)).toBe('drain');
    expect(dueStep({ ...together, drainRan: true }, 20)).toBe('start');
  });

  it('a running plan ends from its end, once', () => {
    const running = plan({ state: 'running', drainRan: true });
    expect(dueStep(running, 29)).toBeNull();
    expect(dueStep(running, 30)).toBe('end');
    expect(dueStep({ ...running, returning: true }, 30)).toBeNull();
    for (const state of ['waiting', 'ended', 'held', 'cancelled'] as const) {
      for (const drainRan of [false, true]) {
        for (const now of [0, 10, 20, 30, 40])
          expect(dueStep(plan({ state, drainRan }), now)).toBeNull();
      }
    }
  });

  it('only a scheduled or waiting plan is cancelled, only a waiting one started, only a running one ended', () => {
    expect(cancelRefusal(plan())).toBeNull();
    expect(cancelRefusal(plan({ state: 'waiting' }))).toBeNull();
    expect(startRefusal(plan({ state: 'waiting', endsAt: 40 }), 39)).toBeNull();
    expect(startRefusal(plan({ state: 'waiting', endsAt: 40 }), 40)).toBe(
      'The end of plan p-7 has passed: it cannot be started.'
    );
    expect(startRefusal(plan({ id: 'p-3' }), 0)).toBe(
      'Plan p-3 is scheduled: only a waiting plan can be started.'
    );
    expect(cancelRefusal(plan({ state: 'running' }))).toBe(
      'Plan p-7 is running: only a scheduled or waiting plan can be cancelled.'
    );
    expect(cancelRefusal(plan({ state: 'held' }))).toBe(
      'Plan p-7 is held: only a scheduled or waiting plan can be cancelled.'
    );
    expect(endRefusal(plan())).toBe('Plan p-7 is scheduled: only a running plan can be ended.');
    expect(endRefusal(plan({ state: 'held' }))).toBe(
      'Plan p-7 is held: only a running plan can be ended.'
    );
    expect(endRefusal(plan({ state: 'running', returning: true }))).toBe(
      'Plan p-7 is already ending.'
    );
    expect(endRefusal(plan({ state: 'running' }))).toBeNull();
  });
});

describe('what the worker does with a plan', () => {
  const MIN = 60_000;
  // It drains at 4:00, starts at 5:00 and ends at 8:00, all in minutes of a day.
  const at = (hours: number, minutes = 0) => (hours * 60 + minutes) * MIN;
  const night = (change: Partial<StorePlan> = {}) =>
    plan({ drainAt: at(4), startsAt: at(5), endsAt: at(8), ...change });

  it('runs a drain up to 15 minutes late, then leaves it to a person', () => {
    expect(nextMove(night(), at(3, 59), null)).toBeNull();
    const run = (late: number) => ({ type: 'run', step: 'drain', late: late * MIN });
    expect(nextMove(night(), at(4), null)).toEqual(run(0));
    expect(nextMove(night(), at(4, 14), null)).toEqual(run(14));
    expect(nextMove(night(), at(4, 15), null)).toEqual(run(15));
    const wait = { type: 'wait', step: 'drain', dueAt: at(4) };
    expect(nextMove(night(), at(4, 15) + 1, null)).toEqual(wait);
    expect(nextMove(night(), at(4, 16), null)).toEqual(wait);
  });

  it('runs a start up to 15 minutes late, from the end of the drain when it comes after its time', () => {
    const drained = night({ drainRan: true });
    const run = (late: number) => ({ type: 'run', step: 'start', late: late * MIN });
    expect(nextMove(drained, at(4, 59), at(4, 1))).toBeNull();
    expect(nextMove(drained, at(5, 14), at(4, 1))).toEqual(run(14));
    expect(nextMove(drained, at(5, 14), null)).toEqual(run(14));
    expect(nextMove(drained, at(5, 16), at(4, 1))).toEqual({
      type: 'wait',
      step: 'start',
      dueAt: at(5),
    });
    const late = night({ drainRan: true, startsAt: at(4) });
    expect(nextMove(late, at(4, 54), at(4, 40))).toEqual(run(14));
    expect(nextMove(late, at(4, 56), at(4, 40))).toEqual({
      type: 'wait',
      step: 'start',
      dueAt: at(4, 40),
    });
  });

  it('runs the end at any lateness, once', () => {
    const running = night({ state: 'running', drainRan: true });
    expect(nextMove(running, at(8), null)).toEqual({ type: 'run', step: 'end', late: 0 });
    expect(nextMove(running, at(9, 14), null)).toEqual({
      type: 'run',
      step: 'end',
      late: 74 * MIN,
    });
    expect(nextMove({ ...running, returning: true }, at(9), null)).toBeNull();
    expect(nextMove(night({ state: 'cancelled', returning: true }), at(9), null)).toBeNull();
  });

  it('gives up a plan whose end passes before its start', () => {
    for (const drainRan of [false, true]) {
      for (const state of ['scheduled', 'waiting'] as const) {
        expect(nextMove(night({ state, drainRan }), at(8), null)).toEqual({ type: 'expire' });
      }
      expect(nextMove(night({ state: 'waiting', drainRan }), at(7, 59), null)).toBeNull();
    }
  });

  it('Start now moves the start to now, and the drain only when it has not run', () => {
    const waiting = night({ state: 'waiting' });
    expect(startedNow(waiting, at(6))).toEqual({
      state: 'scheduled',
      drainAt: at(6),
      startsAt: at(6),
    });
    expect(startedNow({ ...waiting, drainRan: true }, at(6))).toEqual({
      state: 'scheduled',
      drainAt: at(4),
      startsAt: at(6),
    });
  });
});

describe('End now', () => {
  it('ends the plan at once, and never moves an end that has passed', () => {
    expect(endedNow(plan({ state: 'running' }), 25)).toEqual({ endsAt: 25 });
    expect(endedNow(plan({ state: 'running' }), 30)).toEqual({ endsAt: 30 });
    expect(endedNow(plan({ state: 'running' }), 104)).toEqual({ endsAt: 30 });
  });
});

it('knows the id of a plan, as its row gives it', () => {
  expect(PLAN_ID.exec('p-12')?.[1]).toBe('12');
  for (const id of ['p-0', 'p-01', 'p-1x', 'n-1', '1', `p-1${'0'.repeat(15)}`]) {
    expect(PLAN_ID.test(id), id).toBe(false);
  }
});

describe('the steps', () => {
  it.each([
    [' : Not responding', true],
    [' : reboot complete', true],
    [' : Not responding : reboot complete', true],
    [', then more', false],
  ])("a node whose drain reason ends in %j since is the plan's: %s", (added, isOwn) => {
    const p = plan({ drained: ['c1'] });
    const nodes = nodesOf({ c1: node({ drain: PLAN_DRAIN + added }) });
    const left = new Map<string, string[]>();
    expect(stepTargets(p, ['c1'], nodes, left)).toEqual(isOwn ? ['c1'] : []);
    expect(toResume(p, nodes)).toEqual(isOwn ? ['c1'] : []);
  });

  it('the drain of another plan of the same reason is not its own', () => {
    const p = plan({ id: 'p-3', drained: ['c1'] });
    const nodes = nodesOf({ c1: node({ drain: '[bbui] PDU swap (plan p-30, alice)' }) });
    expect(toResume(p, nodes)).toEqual([]);
  });

  it('a step leaves a node already in maintenance or drained by someone else, and goes no further with a failed one', () => {
    const p = plan({ hosts: ['c1', 'c2', 'c3', 'c4', 'c5'], failed: ['c5'] });
    const nodes = {
      c1: node(),
      c2: node({ maintenance: JDOE_MAINTENANCE }),
      c3: node({ drain: '[jdoe] fan' }),
      c4: node({ drain: PLAN_DRAIN }),
      c5: node(),
    };
    const left = new Map<string, string[]>();
    expect(stepTargets(p, p.hosts, nodesOf(nodes), left)).toEqual(['c1', 'c4']);
    expect([...left]).toEqual([
      ['in maintenance', ['c2']],
      ['drained', ['c3']],
    ]);
  });

  it('a step signs, and says what it left and where it failed', () => {
    const left = new Map([
      ['in maintenance', ['c2']],
      ['drained', ['c3']],
    ]);
    const failures = new Map([['Node busy.', ['c5']]]);
    expect(noted(plan(), left, failures)).toBe(
      'PDU swap (plan p-7, alice). Already in maintenance, left as it was: c2. Already drained, left as it was: c3. Failed on c5: Node busy.'
    );
    expect(noted(plan(), new Map(), new Map())).toBe(SIGNED);
  });
});

describe('the return', () => {
  it('the return ends its own maintenance where the checks pass, and leaves a failing node in it', () => {
    const p = plan({ state: 'running', maintained: ['c1', 'c2', 'c3', 'c4'], failed: ['c4'] });
    const nodes = {
      c1: node({ maintenance: PLAN_MAINTENANCE }),
      c2: node({ maintenance: PLAN_MAINTENANCE, passes: false }),
      c3: node({ maintenance: JDOE_MAINTENANCE }),
      c4: node({ maintenance: PLAN_MAINTENANCE }),
    };
    expect(toEndMaintenance(p, nodesOf(nodes))).toEqual({
      inMaintenance: ['c1', 'c2', 'c4'],
      passing: ['c1'],
    });
  });

  it('the return resumes what the plan still holds drained, once out of maintenance', () => {
    const p = plan({ state: 'running', drained: ['c1', 'c2', 'c3'] });
    const nodes = {
      c1: node({ drain: PLAN_DRAIN }),
      c2: node({ drain: PLAN_DRAIN, maintenance: PLAN_MAINTENANCE }),
      c3: node({ drain: '[jdoe] fan' }),
    };
    expect(toResume(p, nodesOf(nodes))).toEqual(['c1']);
  });

  it.each(['supervision: ssh_check_dmesg_errors', '[supervision] ssh_check_dmesg_errors'])(
    'the return holds a node the plan drained that Supervision drained again as %j, unless someone put it in maintenance',
    (drain) => {
      const p = plan({ state: 'running', drained: ['c1', 'c2'] });
      const failing = node({ drain });
      const fan = node({ drain: '[jdoe] fan' });
      expect(heldBySupervision(p, nodesOf({ c1: failing, c2: fan }))).toEqual(['c1']);
      // jdoe takes c1 over: a maintenance of their own.
      const takenOver = { ...failing, maintenance: JDOE_MAINTENANCE };
      expect(heldBySupervision(p, nodesOf({ c1: takenOver, c2: fan }))).toEqual([]);
    }
  );

  it('a plan is held with its failed nodes and those not back, in its order, else ended', () => {
    expect(finishOf(plan({ failed: ['c3'] }), ['c1'])).toEqual({
      state: 'held',
      held: ['c1', 'c3'],
    });
    expect(finishOf(plan(), [])).toEqual({ state: 'ended', held: [] });
  });
});

describe('a node passes', () => {
  const NOW = 1_000_000;
  const facts = (change: Partial<PassFacts> = {}): PassFacts => ({
    failed: 0,
    passed: 3,
    notChecked: [],
    latched: false,
    events: null,
    slurmReason: '',
    outSince: [NOW - 5000],
    now: NOW,
    ...change,
  });
  const notChecked = [{ id: 'check_bmc' }];
  const error = (text: string, ts = NOW - 1000) => ({
    ts,
    src: 'supervision' as const,
    kind: 'Error' as const,
    text,
  });

  it.each<[string, Partial<PassFacts>, boolean | null]>([
    ['nothing failed and one passed, with no event needed', {}, true],
    ['one failed', { failed: 1 }, false],
    ['an error is latched', { latched: true }, false],
    ['nothing passed', { passed: 0 }, false],
    ['nothing was checked', { passed: 0, notChecked, events: [] }, false],
    ['a probe was not checked, the events not read', { notChecked }, null],
    [
      'an error of this outage names it',
      { notChecked, events: [error('Failed: check_bmc')] },
      false,
    ],
    ['the events do not concern it', { notChecked, events: [error('Failed: ssh')] }, true],
    ['there was no event', { notChecked, events: [] }, true],
    [
      'Supervision drained the node for it, the events not read',
      { notChecked, slurmReason: '[supervision] check_bmc' },
      false,
    ],
    [
      'Supervision drained the node for it, and no event names it',
      { notChecked, slurmReason: 'supervision: check_bmc', events: [] },
      false,
    ],
    ['the plan drained the node', { notChecked, slurmReason: PLAN_DRAIN, events: [] }, true],
    [
      'it failed when it was last checked, the events not read',
      { notChecked: [{ id: 'check_bmc', lastChecked: { ok: false, at: 1 } }] },
      false,
    ],
    [
      'it failed when it was last checked, and no event names it',
      { notChecked: [{ id: 'check_bmc', lastChecked: { ok: false, at: 1 } }], events: [] },
      false,
    ],
    [
      'it passed when it was last checked',
      { notChecked: [{ id: 'check_bmc', lastChecked: { ok: true, at: 1 } }], events: [] },
      true,
    ],
  ])('%s', (_, change, expected) => {
    expect(passes(facts(change))).toBe(expected);
  });
});
