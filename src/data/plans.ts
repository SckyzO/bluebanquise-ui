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

/**
 * The first of `hosts` that a scheduled or running plan holds during `when`, with that plan's id,
 * or null. A plan holds its nodes from its drain to its end, `[drainAt, endsAt)`, so two plans that
 * touch do not overlap; an ended, held or cancelled plan holds nothing.
 */
export function planOverlap(
  plans: readonly { id: string; hosts: string[]; drainAt: number; endsAt: number; state: string }[],
  hosts: string[],
  when: { drainAt: number; endsAt: number }
): { host: string; plan: string } | null {
  const holder = new Map<string, string>();
  for (const p of plans) {
    const live = p.state === 'scheduled' || p.state === 'running';
    if (!live || p.endsAt <= when.drainAt || when.endsAt <= p.drainAt) continue;
    for (const name of p.hosts) if (!holder.has(name)) holder.set(name, p.id);
  }
  for (const name of hosts) {
    const plan = holder.get(name);
    if (plan !== undefined) return { host: name, plan };
  }
  return null;
}
