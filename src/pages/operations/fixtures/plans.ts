import type { Plan } from '../../../data/model';
import { HOUR, NOW } from './ops';

/** A plan by hand: a maintenance on c001, scheduled from `startsAt` for 4 hours. */
export function makePlan(id: string, startsAt: number, over: Partial<Plan> = {}): Plan {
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
    at: NOW - 24 * HOUR,
    state: 'scheduled',
    held: [],
    drained: null,
    maintained: [],
    failed: [],
    ...over,
  };
}
