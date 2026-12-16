// The Planned tab's words and the plans it counts: pure functions of the board's plans, so the
// tab's badge and its list below md count the same plans.
import type { BadgeProps, EventCalendarIntent } from '@sckyzo/cosmos-react';
import type { Plan } from '../../data/model';
import { fold } from '../../data/nodeset';
import type { PlanKind } from '../../data/plans';

const DAY = 86_400_000;

/** How far ahead Planned counts: its badge and its list below md. */
const AHEAD_MS = 7 * DAY;

export const PLAN_KIND_LABELS: Record<PlanKind, string> = {
  maintenance: 'Maintenance',
  drain: 'Drain only',
  update: 'Update',
};

/** The color of each kind in the calendar (spec §9). */
export const PLAN_KIND_INTENTS: Record<PlanKind, EventCalendarIntent> = {
  maintenance: 'brand',
  drain: 'warning',
  update: 'violet',
};

/** The kind's badge in the list below md: the calendar's color where `Badge` has it, no violet. */
export const PLAN_KIND_BADGES: Record<PlanKind, BadgeProps['intent']> = {
  maintenance: 'brand',
  drain: 'warning',
  update: 'neutral',
};

export const PLAN_STATE_LABELS: Record<Plan['state'], string> = {
  scheduled: 'Scheduled',
  running: 'Running',
  ended: 'Ended',
  held: 'Held',
  cancelled: 'Cancelled',
};

/**
 * The plans of the next 7 days: the running ones, and the scheduled ones that start within 7 days
 * of `now`, by start, then in the order they were made.
 */
export function upcomingPlans(plans: readonly Plan[], now: number): Plan[] {
  return plans
    .filter(
      (p) => p.state === 'running' || (p.state === 'scheduled' && p.startsAt <= now + AHEAD_MS)
    )
    .sort(
      (a, b) => a.startsAt - b.startsAt || a.id.localeCompare(b.id, undefined, { numeric: true })
    );
}

/** What names a plan: its reason; for a viewer, who gets none, its kind and its nodes. */
export function planName(plan: Plan): string {
  return plan.reason ?? `${PLAN_KIND_LABELS[plan.kind]} on ${fold(plan.hosts)}`;
}

/** "32 nodes", "1 node". */
export const nodeCount = (n: number): string => (n === 1 ? '1 node' : `${n} nodes`);

/**
 * A plan's event in the calendar, which shows only its first words: "rack r02 firmware, 32 nodes,
 * mlefevre". A drain says so first, then its nodes and its reason, as the mockup has it: "Drain
 * c[353-368], Storage move". A viewer's names the kind and the nodes (`planName`).
 */
export function eventTitle(plan: Plan): string {
  if (plan.kind === 'drain' && plan.reason !== null) {
    return `Drain ${fold(plan.hosts)}, ${plan.reason}`;
  }
  return [planName(plan), nodeCount(plan.hosts.length), plan.assignee].join(', ');
}
