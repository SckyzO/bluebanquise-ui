import { describe, expect, it } from 'vitest';
import {
  cancelRefusal,
  dueStep,
  endRefusal,
  finishOf,
  heldBySupervision,
  noted,
  passes,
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
    for (const state of ['ended', 'held', 'cancelled'] as const) {
      for (const drainRan of [false, true]) {
        for (const now of [0, 10, 20, 30, 40])
          expect(dueStep(plan({ state, drainRan }), now)).toBeNull();
      }
    }
  });

  it('only a scheduled plan is cancelled, only a running one ended', () => {
    expect(cancelRefusal(plan())).toBeNull();
    expect(cancelRefusal(plan({ state: 'running' }))).toBe(
      'Plan p-7 is running: only a scheduled plan can be cancelled.'
    );
    expect(cancelRefusal(plan({ state: 'held' }))).toBe(
      'Plan p-7 is held: only a scheduled plan can be cancelled.'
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

describe('the steps', () => {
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
