import { describe, expect, it } from 'vitest';
import type { Plan } from '../../data/model';
import { createSimulatorSource } from '../../sim';
import { createWorld } from '../../sim/world';
import { HOUR, NOW } from './fixtures/ops';
import { eventTitle, nodeCount, planName, upcomingPlans } from './planned';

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
    ];
    expect(upcomingPlans(plans, NOW).map((p) => p.id)).toEqual([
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
