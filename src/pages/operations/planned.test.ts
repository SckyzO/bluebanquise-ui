import { describe, expect, it } from 'vitest';
import type { Host, Plan } from '../../data/model';
import { createSimulatorSource } from '../../sim';
import { createWorld } from '../../sim/world';
import { HOUR, NOW, makeHost } from './fixtures/ops';
import { eventTitle, heldGroups, nodeCount, planIntent, planName, upcomingPlans } from './planned';

const DAY = 24 * HOUR;

/** A plan by hand: a maintenance on c001, scheduled from `startsAt` for 4 hours. */
function makePlan(id: string, startsAt: number, over: Partial<Plan> = {}): Plan {
  return {
    id,
    kind: 'maintenance',
    hosts: ['c001'],
    reason: 'Fan swap',
    drainAt: startsAt,
    startsAt,
    endsAt: startsAt + 4 * HOUR,
    assignee: 'jdoe',
    by: 'jdoe',
    at: NOW - DAY,
    state: 'scheduled',
    held: [],
    drained: null,
    maintained: [],
    failed: [],
    ...over,
  };
}

describe('upcomingPlans', () => {
  it('keeps the running plans and those that start within 7 days, by start', () => {
    const plans = [
      makePlan('p-later', NOW + 3 * DAY),
      makePlan('p-soon', NOW + HOUR),
      makePlan('p-running', NOW - HOUR, { state: 'running' }),
      makePlan('p-edge', NOW + 7 * DAY),
      makePlan('p-past-week', NOW + 7 * DAY + 1),
      makePlan('p-ended', NOW - 2 * DAY, { state: 'ended' }),
      makePlan('p-held', NOW - 2 * DAY, { state: 'held', held: ['c001'] }),
      makePlan('p-cancelled', NOW + HOUR, { state: 'cancelled' }),
      // It waits for a person, however long ago it was due.
      makePlan('p-missed', NOW - 9 * DAY, { state: 'waiting' }),
    ];
    expect(upcomingPlans(plans, NOW).map((p) => p.id)).toEqual([
      'p-missed',
      'p-running',
      'p-soon',
      'p-later',
      'p-edge',
    ]);
  });

  it('two plans that start together come in the order they were made: p-9 before p-10', () => {
    const plans = [makePlan('p-10', NOW + HOUR), makePlan('p-9', NOW + HOUR)];
    expect(upcomingPlans(plans, NOW).map((p) => p.id)).toEqual(['p-9', 'p-10']);
  });

  it('the three seeded plans are upcoming at NOW', () => {
    const plans = createSimulatorSource(createWorld(NOW)).getSnapshot().board.plans;
    expect(upcomingPlans(plans, NOW).map((p) => p.reason)).toEqual([
      'rack r02 firmware',
      'Storage move',
      'Slurm 24.05.5 on partition gpu',
    ]);
  });
});

describe('planName', () => {
  it('is the reason, or for a viewer, who has none, the kind and the nodes', () => {
    expect(planName(makePlan('p-1', NOW))).toBe('Fan swap');
    const nodes = { hosts: ['c033', 'c034', 'c035'], reason: null };
    expect(planName(makePlan('p-1', NOW, nodes))).toBe('Maintenance on c[033-035]');
    expect(planName(makePlan('p-1', NOW, { ...nodes, kind: 'drain' }))).toBe(
      'Drain only on c[033-035]'
    );
    expect(planName(makePlan('p-1', NOW, { ...nodes, kind: 'update' }))).toBe(
      'Update on c[033-035]'
    );
  });
});

describe('nodeCount', () => {
  it('says "node" for one and "nodes" for any other count, zero included', () => {
    expect(nodeCount(0)).toBe('0 nodes');
    expect(nodeCount(1)).toBe('1 node');
    expect(nodeCount(32)).toBe('32 nodes');
  });
});

describe('eventTitle', () => {
  it('names a few nodes only of a drain on a long scattered set', () => {
    const hosts = Array.from({ length: 40 }, (_, i) => `c${String(2 * i + 1).padStart(3, '0')}`);
    expect(eventTitle(makePlan('p-1', NOW, { hosts, kind: 'drain', reason: 'Storage move' }))).toBe(
      'Drain c[001,003,005] and 37 more, Storage move'
    );
  });

  const hosts = ['c033', 'c034', 'c035'];

  it('is the name, the node count and who intervenes, with no dot between them', () => {
    expect(eventTitle(makePlan('p-1', NOW, { hosts }))).toBe('Fan swap, 3 nodes, jdoe');
    expect(eventTitle(makePlan('p-1', NOW, { hosts, kind: 'update' }))).toBe(
      'Fan swap, 3 nodes, jdoe'
    );
    expect(eventTitle(makePlan('p-1', NOW))).toBe('Fan swap, 1 node, jdoe');
  });

  it('a drain says so first, then its nodes and its reason as typed', () => {
    expect(eventTitle(makePlan('p-1', NOW, { hosts, kind: 'drain', reason: 'Storage move' }))).toBe(
      'Drain c[033-035], Storage move'
    );
  });

  it("a viewer's title is the kind and the nodes, whatever the kind", () => {
    expect(eventTitle(makePlan('p-1', NOW, { hosts, reason: null }))).toBe(
      'Maintenance on c[033-035], 3 nodes, jdoe'
    );
    expect(eventTitle(makePlan('p-1', NOW, { hosts, reason: null, kind: 'drain' }))).toBe(
      'Drain only on c[033-035], 3 nodes, jdoe'
    );
  });
});

describe('a plan that was not started', () => {
  it('says so first in the calendar, in red, whatever its kind', () => {
    const missed = makePlan('p-1', NOW, { state: 'waiting' });
    expect(eventTitle(missed)).toBe('Not started: Fan swap, 1 node, jdoe');
    expect(eventTitle({ ...missed, kind: 'drain' })).toBe('Not started: Drain c001, Fan swap');
    expect(planIntent({ ...missed, kind: 'drain' })).toBe('danger');
    expect(planIntent({ ...missed, state: 'scheduled' })).toBe('brand');
  });
});

describe('heldGroups', () => {
  const plan = (over: Partial<Plan>) => makePlan('p-1', NOW - DAY, { state: 'held', ...over });
  const maintenance = { supervision: 'maintenance', slurm: 'ok' } as const;

  it('tells the nodes still out from those that are back, by what the packs say now', () => {
    const REFUSAL = 'Low RealMemory (reported:1 < 100.00% of configured:2)';
    const hosts = [
      makeHost('c001', { packs: maintenance }),
      // The Resume of its end failed on it, and it is still drained: it has not come back.
      makeHost('c002', { slurm: 'drain', slurmReason: '[bbui] Fan swap (plan p-1, jdoe)' }),
      makeHost('c003'),
      makeHost('c004'),
      makeHost('c005', { slurm: 'drain', slurmReason: REFUSAL }),
      makeHost('c006', { packs: { supervision: 'unknown', slurm: 'unknown' }, fed: 'unknown' }),
    ];
    const held = ['c001', 'c002', 'c003', 'c004', 'c005', 'c006', 'c007'];
    expect(heldGroups(plan({ hosts: held, held, failed: ['c002', 'c003'] }), hosts, true)).toEqual([
      { why: 'out', hosts: ['c001', 'c002'] },
      { why: 'refused', hosts: ['c005'] },
      { why: 'failed', hosts: ['c003'] },
      { why: 'back', hosts: ['c004'] },
      { why: 'unknown', hosts: ['c006', 'c007'] },
    ]);
  });

  it.each<[string, Partial<Host>, string]>([
    [
      'Slurm is old',
      { packs: { supervision: 'error', slurm: 'unknown' }, fed: 'error' },
      'unknown',
    ],
    // What it said before does not count either.
    [
      'Slurm is old, and had the node drained',
      { packs: { supervision: 'ok', slurm: 'unknown' }, slurm: 'drain', fed: 'unknown' },
      'unknown',
    ],
    ['Supervision is old', { packs: { supervision: 'unknown', slurm: 'ok' } }, 'unknown'],
    [
      'Supervision is old, and Slurm has the node drained',
      { packs: { supervision: 'unknown', slurm: 'ok' }, slurm: 'drain', fed: 'unknown' },
      'out',
    ],
    [
      'Slurm is old, and Supervision has the node in maintenance',
      { packs: { supervision: 'maintenance', slurm: 'unknown' }, fed: 'maintenance' },
      'out',
    ],
    [
      'Operation alone is old',
      { packs: { supervision: 'ok', operation: 'unknown', slurm: 'ok' }, fed: 'unknown' },
      'failed',
    ],
    ['a node with no Slurm', { packs: { supervision: 'ok' }, slurm: null }, 'failed'],
  ])('%s: tells of a node only what the packs it needs say', (_, over, why) => {
    const held = ['c001'];
    const groups = heldGroups(
      plan({ hosts: held, held, failed: held }),
      [makeHost('c001', over)],
      true
    );
    expect(groups).toEqual([{ why, hosts: held }]);
  });

  it('calls no node back while Slurm has never answered: it may still be drained', () => {
    const held = ['c001', 'c002'];
    const hosts = [
      makeHost('c001', { packs: { supervision: 'ok' }, slurm: null }),
      makeHost('c002', { packs: { supervision: 'maintenance' }, slurm: null }),
    ];
    expect(heldGroups(plan({ hosts: held, held }), hosts, false)).toEqual([
      { why: 'out', hosts: ['c002'] },
      { why: 'unknown', hosts: ['c001'] },
    ]);
  });

  it('says nothing of the other nodes of the plan, nor of a plan cancelled with none held', () => {
    const cancelled = plan({ state: 'cancelled', failed: ['c001'] });
    expect(heldGroups(cancelled, [makeHost('c001')], true)).toEqual([]);
  });
});
