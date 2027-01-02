import { describe, expect, it } from 'vitest';
import {
  cancelRefusal,
  dueStep,
  endedNow,
  endRefusal,
  finishOf,
  givesBack,
  outAgain,
  nextMove,
  noted,
  notStartedText,
  passes,
  PLAN_ID,
  readyAt,
  startedNow,
  startRefusal,
  stepAction,
  stepTargets,
  toEndMaintenance,
  toResume,
  waitsForNodes,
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
  reboot: null,
  refused: false,
  down: null,
  passes: true,
  ...change,
});

const nodesOf = (nodes: Record<string, PlanNode>) => (name: string) => nodes[name];
const inSlurm = () => true;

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

  it('counts a drain too from the time before which nothing was missed', () => {
    // It waited for another plan until 4:40.
    expect(nextMove(night(), at(4, 55), at(4, 40))).toEqual({
      type: 'run',
      step: 'drain',
      late: 15 * MIN,
    });
    expect(nextMove(night(), at(4, 55) + 1, at(4, 40))).toEqual({
      type: 'wait',
      step: 'drain',
      dueAt: at(4, 40),
    });
    // Free before its time, it is late from its time.
    expect(nextMove(night(), at(4, 16), at(3))).toMatchObject({ type: 'wait', dueAt: at(4) });
    expect(nextMove(night(), at(3, 59), at(3))).toBeNull();
  });

  it('nothing was missed before the end of its drain, nor before its nodes were free', () => {
    expect(readyAt({ drainEnded: null, freedAt: null })).toBeNull();
    expect(readyAt({ drainEnded: 5, freedAt: null })).toBe(5);
    expect(readyAt({ drainEnded: null, freedAt: 6 })).toBe(6);
    expect(readyAt({ drainEnded: 5, freedAt: 6 })).toBe(6);
    expect(readyAt({ drainEnded: 7, freedAt: 6 })).toBe(7);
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

  it('starts a Drain only plan however late once its drain ran: its nodes are out', () => {
    const drained = night({ kind: 'drain', drainRan: true });
    const run = (late: number) => ({ type: 'run', step: 'start', late: late * MIN });
    expect(nextMove(drained, at(4, 59), at(4, 1))).toBeNull();
    expect(nextMove(drained, at(5), at(4, 1))).toEqual(run(0));
    expect(nextMove(drained, at(5, 16), at(4, 1))).toEqual(run(16));
    expect(nextMove(drained, at(8), null)).toEqual(run(180));
    expect(nextMove(drained, at(9), null)).toEqual(run(240));
    // Its drain may be missed, as any other.
    const planned = night({ kind: 'drain' });
    expect(nextMove(planned, at(4, 16), null)).toMatchObject({ type: 'wait', step: 'drain' });
    expect(nextMove(planned, at(8), null)).toEqual({ type: 'expire' });
  });

  it('gives its nodes back from its end, or while it returns, whatever is left to run', () => {
    const states = ['scheduled', 'waiting', 'running', 'ended', 'held', 'cancelled'] as const;
    for (const state of states) {
      for (const kind of ['maintenance', 'drain'] as const) {
        for (const [drainRan, returning] of [
          [false, false],
          [true, false],
          [true, true],
        ] as const) {
          for (const now of [at(3), at(4), at(5), at(8) - 1, at(8), at(9)]) {
            const one = night({ state, kind, drainRan, returning });
            const move = nextMove(one, now, null);
            const isOver = move?.type === 'expire' || (move?.type === 'run' && move.step === 'end');
            // The one plan whose start is still to run past its end.
            const isLate = move?.type === 'run' && move.step === 'start' && now >= at(8);
            const label = `${state} ${kind} ${drainRan} ${returning} ${now / MIN}`;
            expect(givesBack(one, now), label).toBe(returning || isOver || isLate);
          }
        }
      }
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

describe('two plans on the same nodes', () => {
  // p-7 drains at 10. The other one is over by then, on c4 as well.
  const other = (change: Partial<StorePlan> = {}) =>
    plan({ id: 'p-3', hosts: ['c9', 'c4'], drainAt: 1, startsAt: 2, endsAt: 10, ...change });

  it.each<[string, Partial<StorePlan>, boolean]>([
    ['runs, its end due', { state: 'running', drainRan: true }, true],
    ['runs, its end to come', { state: 'running', drainRan: true, endsAt: 11 }, false],
    ['returns after its end', { state: 'running', drainRan: true, returning: true }, true],
    ['returns after a cancel', { state: 'cancelled', returning: true, endsAt: 40 }, true],
    ['has never started, its end passed', { state: 'waiting' }, true],
    ['has never drained, its end passed', { state: 'scheduled' }, true],
    [
      'has drained alone and not started, its end passed',
      { kind: 'drain', state: 'scheduled', drainRan: true },
      true,
    ],
    ['comes later', { drainAt: 30, startsAt: 31, endsAt: 40 }, false],
    ['has ended', { state: 'ended' }, false],
    ['is held', { state: 'held' }, false],
    ['was cancelled', { state: 'cancelled' }, false],
  ])('a drain or a start that is due waits for one that %s: %s', (_, change, expected) => {
    const both = [plan(), other(change)];
    expect(givesBack(both[1]!, 10)).toBe(expected);
    expect(waitsForNodes(plan(), both, 10)).toBe(expected);
    expect(waitsForNodes(plan(), [...both].reverse(), 10)).toBe(expected);
    expect(waitsForNodes(plan({ drainRan: true, startsAt: 10 }), both, 10)).toBe(expected);
  });

  it('waits for no plan on other nodes, nor for itself', () => {
    const running = other({ state: 'running', drainRan: true });
    expect(waitsForNodes(plan(), [{ ...running, hosts: ['c9'] }], 10)).toBe(false);
    const alone = plan({ state: 'cancelled', returning: true });
    expect(waitsForNodes(plan(), [alone], 10)).toBe(false);
  });

  it('an end waits for nobody, nor does a plan whose end passes before its start', () => {
    const running = other({ state: 'running', drainRan: true });
    for (const state of ['scheduled', 'waiting', 'running'] as const) {
      expect(waitsForNodes(plan({ state }), [running], 30), state).toBe(false);
    }
    const [a, b] = [plan(), other()];
    expect([waitsForNodes(a, [b], 30), waitsForNodes(b, [a], 30)]).toEqual([false, false]);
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
    expect(stepTargets(p, ['c1'], nodes, left, inSlurm)).toEqual(isOwn ? ['c1'] : []);
    expect(toResume(p, nodes)).toEqual(isOwn ? ['c1'] : []);
  });

  it.each(['', ' : Not responding', ' : reboot complete'])(
    'a node that reboots with the reason of the plan%s is still drained by it',
    (added) => {
      const p = plan({ drainRan: true, drained: ['c1'] });
      const nodes = nodesOf({ c1: node({ reboot: PLAN_DRAIN + added }) });
      const left = new Map<string, string[]>();
      expect(stepTargets(p, ['c1'], nodes, left, inSlurm)).toEqual(['c1']);
      expect(left.size).toBe(0);
      expect(toResume(p, nodes)).toEqual(['c1']);
    }
  );

  it('one that reboots with another reason is drained, or left once the plan had drained it', () => {
    const nodes = nodesOf({ c1: node({ reboot: 'Reboot ASAP' }), c2: node({ reboot: '' }) });
    const left = new Map<string, string[]>();
    expect(stepTargets(plan(), ['c1', 'c2'], nodes, left, inSlurm)).toEqual(['c1', 'c2']);
    expect(left.size).toBe(0);
    const p = plan({ drainRan: true, drained: ['c1', 'c2'] });
    expect(stepTargets(p, ['c1', 'c2'], nodes, left, inSlurm)).toEqual([]);
    expect([...left]).toEqual([['rebooting', ['c1', 'c2']]]);
    expect(toResume(p, nodes)).toEqual([]);
  });

  it('the drain of another plan of the same reason is not its own', () => {
    const p = plan({ id: 'p-3', drained: ['c1'] });
    const nodes = nodesOf({ c1: node({ drain: '[bbui] PDU swap (plan p-30, alice)' }) });
    expect(toResume(p, nodes)).toEqual([]);
  });

  it('nor is the maintenance of another plan of the same reason', () => {
    const p = plan({ id: 'p-3', state: 'running', maintained: ['c1'] });
    const other = { by: 'bbui', reason: 'PDU swap (plan p-30, alice)' };
    const nodes = nodesOf({ c1: node({ maintenance: other }) });
    expect(toEndMaintenance(p, nodes)).toEqual({ inMaintenance: [], passing: [] });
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
    expect(stepTargets(p, p.hosts, nodesOf(nodes), left, inSlurm)).toEqual(['c1', 'c4']);
    expect([...left]).toEqual([
      ['in maintenance', ['c2']],
      ['drained', ['c3']],
    ]);
  });

  it('a start leaves a node that somebody has put back in service since the drain', () => {
    const p = plan({ drainRan: true, drained: ['c1', 'c2', 'c3'] });
    const nodes = {
      c1: node({ drain: PLAN_DRAIN }),
      c2: node(),
      // Put back, then taken by somebody: what holds it now is what the entry says.
      c3: node({ drain: '[jdoe] fan' }),
      // It was never in Slurm.
      c4: node(),
    };
    const left = new Map<string, string[]>();
    const isRead = (name: string) => name !== 'c4';
    expect(stepTargets(p, p.hosts, nodesOf(nodes), left, isRead)).toEqual(['c1', 'c4']);
    expect([...left]).toEqual([
      ['back in service', ['c2']],
      ['drained', ['c3']],
    ]);
    expect(noted(p, new Map([['back in service', ['c2']]]), new Map())).toBe(
      `${SIGNED}. Already back in service, left as it was: c2.`
    );
  });

  it('a step leaves a node that is down, unless it only does not answer', () => {
    const p = plan({ drainRan: true, drained: ['c3', 'c4'] });
    const nodes = nodesOf({
      c1: node({ down: 'other' }),
      c2: node({ down: 'silent' }),
      // Drained by the plan, then resumed: one was set down since, the other does not answer yet.
      c3: node({ down: 'other' }),
      c4: node({ down: 'silent' }),
    });
    const left = new Map<string, string[]>();
    expect(stepTargets(p, p.hosts, nodes, left, inSlurm)).toEqual(['c2']);
    expect([...left]).toEqual([
      ['down', ['c1', 'c3']],
      ['resumed', ['c4']],
    ]);
    expect(noted(p, new Map([['down', ['c1']]]), new Map())).toBe(
      `${SIGNED}. Already down, left as it was: c1.`
    );
    expect(toResume(p, nodes)).toEqual([]);
    expect(outAgain(p, nodes)).toEqual([]);
  });

  it('a maintenance comes before what Slurm says of a node that is down', () => {
    const nodes = nodesOf({ c1: node({ down: 'other', maintenance: JDOE_MAINTENANCE }) });
    const left = new Map<string, string[]>();
    expect(stepTargets(plan(), ['c1'], nodes, left, inSlurm)).toEqual([]);
    expect([...left]).toEqual([['in maintenance', ['c1']]]);
  });

  it('nor does it take a node for one put back while Slurm does not say how it is', () => {
    const p = plan({ drainRan: true, drained: ['c1', 'c2', 'c3', 'c4'] });
    const nodes = nodesOf({ c1: node(), c2: node(), c3: node(), c4: node() });
    const left = new Map<string, string[]>();
    expect(stepTargets(p, p.hosts, nodes, left, () => false)).toEqual(p.hosts);
    expect(left.size).toBe(0);
  });

  it.each<[string, 'drain' | 'start', number, string[], string[], string | null]>([
    ['a drain that nodes took', 'drain', 2, [], ['c4'], 'drained'],
    ['one that found them all held', 'drain', 0, ['drained'], [], 'drained'],
    ['one that failed on all it tried', 'drain', 0, ['drained'], ['c4'], 'failed'],
    ['a start that nodes took', 'start', 2, [], ['c4'], 'Start maintenance'],
    ['one that failed on all it tried', 'start', 0, ['back in service'], ['c4'], 'failed'],
    ['one that found them all held', 'start', 0, ['in maintenance'], [], null],
  ])('the entry of %s (%s)', (_, step, took, left, failed, action) => {
    const notes = new Map(left.map((why) => [why, ['c1']]));
    const failures = new Map(failed.map((name) => ['Node busy', [name]]));
    expect(stepAction(plan(), step, took, notes, failures)).toBe(action);
  });

  it('a start that no node took says what changed since the drain, which only it knows', () => {
    const p = plan({ drainRan: true, drained: ['c2'] });
    const action = (left: [string, string[]][]) =>
      stepAction(p, 'start', 0, new Map(left), new Map());
    for (const why of ['back in service', 'rebooting', 'drained', 'in maintenance']) {
      expect(
        action([
          ['drained', ['c1']],
          [why, ['c1', 'c2']],
        ]),
        why
      ).toBe('not started');
    }
    // The entry of the drain has said it.
    expect(action([['drained', ['c1', 'c3']]])).toBeNull();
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
      expect(outAgain(p, nodesOf({ c1: failing, c2: fan }))).toEqual(['c1']);
      // jdoe takes c1 over: a maintenance of their own.
      const takenOver = { ...failing, maintenance: JDOE_MAINTENANCE };
      expect(outAgain(p, nodesOf({ c1: takenOver, c2: fan }))).toEqual([]);
      const rebooting = node({ reboot: drain });
      expect(outAgain(p, nodesOf({ c1: rebooting, c2: fan }))).toEqual(['c1']);
    }
  );

  it('a node the plan drained that Slurm refuses since stays the plan’s, and has not come back', () => {
    const p = plan({ state: 'running', drained: ['c1'] });
    const refused = node({ down: 'other', refused: true });
    const nodes = nodesOf({ c1: refused, c2: refused });
    const left = new Map<string, string[]>();
    expect(stepTargets(p, ['c1', 'c2'], nodes, left, () => true)).toEqual(['c1']);
    expect(left).toEqual(new Map([['down', ['c2']]]));
    expect(outAgain(p, nodes)).toEqual(['c1']);
    // It registers well since: Slurm still drains it, with its own reason.
    const corrected = nodesOf({ c1: node({ drain: 'Low CPUs', refused: true }) });
    expect(stepTargets(p, ['c1'], corrected, new Map(), () => true)).toEqual(['c1']);
    expect(outAgain(p, corrected)).toEqual(['c1']);
    const takenOver = { ...refused, maintenance: JDOE_MAINTENANCE };
    expect(outAgain(p, nodesOf({ c1: takenOver }))).toEqual([]);
  });

  it('a text that would be too long counts its long sets, and keeps why nodes failed', () => {
    const many = Array.from({ length: 250 }, (_, i) => `c${1000 + 20 * i}`);
    const text = noted(plan(), new Map([['drained', many]]), new Map([['No room', ['c1', 'c2']]]));
    expect(text).toMatch(
      /\. Already drained, left as they were: 250 nodes\. Failed on c\[1-2\]: No room\.$/
    );
  });

  it('a plan that was not started says what held its nodes, and names them unless it held all', () => {
    const due = 'Not started: due at 2026-12-11 08:00 UTC';
    const text = (reasons: string[], holds: [string, string[]][]) =>
      notStartedText(
        { hosts: ['c1', 'c2', 'c3'] },
        Date.UTC(2026, 11, 11, 8),
        reasons,
        new Map(holds)
      );
    expect(text([], [])).toBe(due);
    expect(text([], [['No room', ['c1', 'c2', 'c3']]])).toBe(`${due}, No room`);
    expect(text([], [['No room', ['c1', 'c3']]])).toBe(`${due}, No room (c[1,3])`);
    expect(
      text(
        ['BBUI was down'],
        [
          ['No room', ['c1']],
          ['a job runs', ['c2', 'c3']],
        ]
      )
    ).toBe(`${due}, BBUI was down, No room (c1), and a job runs (c[2-3])`);
  });

  it('and counts its long sets rather than lose its last reason', () => {
    const many = Array.from({ length: 250 }, (_, i) => `c${1000 + 20 * i}`);
    const holds = new Map([
      ['No room', many],
      ['a job runs', ['c1']],
    ]);
    expect(notStartedText({ hosts: ['c1', ...many] }, 0, [], holds)).toMatch(
      /UTC, No room \(250 nodes\), and a job runs \(c1\)$/
    );
  });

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
