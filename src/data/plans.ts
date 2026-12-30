// Planned maintenances, as the store and the plan dialog both read them: what a plan asks for, and
// the rule that refuses a second plan on a node in the same window.

/** Maintenance (drain, maintenance, back), Drain only (drain, resume), or Update, a maintenance. */
export type PlanKind = 'maintenance' | 'drain' | 'update';

/** What a user asks for when they plan a maintenance. Times in ms since 1970. */
export interface PlanInput {
  kind: PlanKind;
  hosts: string[];
  reason: string;
  /** When the drain starts: at the start, or up to 24 hours before it. */
  drainAt: number;
  startsAt: number;
  endsAt: number;
  /** Who intervenes. */
  assignee: string;
}

/** The states of a plan that holds its nodes: a waiting one may still be started. */
const LIVE_STATES = ['scheduled', 'waiting', 'running'];
export const isLivePlan = ({ state }: { state: string }): boolean => LIVE_STATES.includes(state);

/**
 * The first of `hosts` that a scheduled, waiting or running plan holds during `when`, with that
 * plan's id, or null. A plan holds its nodes from its drain to its end, `[drainAt, endsAt)`, so two
 * plans that touch do not overlap; an ended, held or cancelled plan holds nothing.
 */
export function planOverlap(
  plans: readonly { id: string; hosts: string[]; drainAt: number; endsAt: number; state: string }[],
  hosts: string[],
  when: { drainAt: number; endsAt: number }
): { host: string; plan: string } | null {
  const holder = new Map<string, string>();
  for (const p of plans) {
    if (!isLivePlan(p) || p.endsAt <= when.drainAt || when.endsAt <= p.drainAt) continue;
    for (const name of p.hosts) if (!holder.has(name)) holder.set(name, p.id);
  }
  for (const name of hosts) {
    const plan = holder.get(name);
    if (plan !== undefined) return { host: name, plan };
  }
  return null;
}

/** When a plan drains: its drain time, or now once that has passed, as the store drains at once. */
export const drainFrom = (drainAt: number, now: number): number => Math.max(drainAt, now);

/** Why a Drain only plan with no Slurm node is refused, by the store and the dialog alike. */
export const NO_SLURM_NODE = 'None of them is a Slurm node.';

/**
 * What stops a plan from taking its nodes. Each side words an overlap: the store in UTC, the
 * dialog in the Times zone.
 */
export type PlanConflict = { type: 'no-slurm' } | { type: 'overlap'; host: string; plan: string };

/**
 * What stops `plan` from taking its nodes, or null: a Drain only plan with no Slurm node
 * (`isSlurm`), else the first of its nodes another plan holds in its window, which runs from
 * `drainFrom` to its end.
 */
export function planConflict(
  plans: Parameters<typeof planOverlap>[0],
  plan: { kind: PlanKind; hosts: string[]; drainAt: number; endsAt: number },
  isSlurm: (host: string) => boolean,
  now: number
): PlanConflict | null {
  if (plan.kind === 'drain' && !plan.hosts.some(isSlurm)) return { type: 'no-slurm' };
  const window = { drainAt: drainFrom(plan.drainAt, now), endsAt: plan.endsAt };
  const overlap = planOverlap(plans, plan.hosts, window);
  return overlap === null ? null : { type: 'overlap', ...overlap };
}
