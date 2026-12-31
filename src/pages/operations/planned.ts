// The Planned tab's words and the plans it counts: pure functions of the board's plans, so the
// tab's badge and its list below md count the same plans.
import type { EventCalendarIntent } from '@sckyzo/cosmos-react';
import { countText } from '../../data/clusterSize';
import type { Host, Plan, PlanRunner } from '../../data/model';
import { fold, namesText, SAID_MAX } from '../../data/nodeset';
import { isRefusal } from '../../data/normalize/slurmNodes';
import type { PlanKind } from '../../data/plans';
import { inMaintenance } from '../../data/production';

const DAY = 86_400_000;

/** How far ahead Planned counts: its badge and its list below md. */
const AHEAD_MS = 7 * DAY;

export const PLAN_KIND_LABELS: Record<PlanKind, string> = {
  maintenance: 'Maintenance',
  drain: 'Drain only',
  update: 'Update',
};

/** The color of each kind, in the calendar and in the list below md. */
export const PLAN_KIND_INTENTS: Record<PlanKind, EventCalendarIntent> = {
  maintenance: 'brand',
  drain: 'warning',
  update: 'violet',
};

export const PLAN_STATE_LABELS: Record<Plan['state'], string> = {
  scheduled: 'Scheduled',
  waiting: 'Not started',
  running: 'Running',
  ended: 'Ended',
  held: 'Held',
  cancelled: 'Cancelled',
};

/**
 * The plans of the next 7 days: the running ones, those that were not started, which wait for a
 * person, and the scheduled ones that start within 7 days of `now`, by start, then in the order they
 * were made.
 */
export function upcomingPlans(plans: readonly Plan[], now: number): Plan[] {
  return plans
    .filter(
      (p) =>
        p.state === 'running' ||
        p.state === 'waiting' ||
        (p.state === 'scheduled' && p.startsAt <= now + AHEAD_MS)
    )
    .sort(
      (a, b) => a.startsAt - b.startsAt || a.id.localeCompare(b.id, undefined, { numeric: true })
    );
}

/** What names a plan: its reason; for a viewer, who gets none, its kind and its nodes. */
export function planName(plan: Plan): string {
  return plan.reason ?? `${PLAN_KIND_LABELS[plan.kind]} on ${namesText(plan.hosts)}`;
}

/** "32 nodes", "1 node". */
export const nodeCount = (n: number): string => (n === 1 ? '1 node' : `${countText(n)} nodes`);

/**
 * A plan's event in the calendar, where a short block shows only its first words: "rack r02
 * firmware, 32 nodes, mlefevre". A drain says so first, then its nodes and its reason: "Drain
 * c[353-368], Storage move". A viewer's names the kind and the nodes (`planName`). One that was not
 * started says that before anything else: its color alone would not.
 */
export function eventTitle(plan: Plan): string {
  const title = plannedTitle(plan);
  return plan.state === 'waiting' ? `${PLAN_STATE_LABELS.waiting}: ${title}` : title;
}

function plannedTitle(plan: Plan): string {
  if (plan.kind === 'drain' && plan.reason !== null) {
    return `Drain ${namesText(plan.hosts)}, ${plan.reason}`;
  }
  return [planName(plan), nodeCount(plan.hosts.length), plan.assignee].join(', ');
}

/** The nodes of a plan for a text that counts them too; null for a set too long for one. */
export function shortSet({ hosts }: Pick<Plan, 'hosts'>): string | null {
  const set = fold(hosts);
  return set.length <= SAID_MAX ? set : null;
}

/** The color of a plan: its kind's, or red while it waits for a person. */
export const planIntent = (plan: Plan): EventCalendarIntent =>
  plan.state === 'waiting' ? 'danger' : PLAN_KIND_INTENTS[plan.kind];

/** When the step that a plan missed was due: its drain, or its start once the drain has run. */
export const dueAt = (plan: Plan): number => (plan.drained === null ? plan.drainAt : plan.startsAt);

/** What a plan that was not started has done to its nodes. It says nothing of their state now. */
export function drainedText({ drained, hosts }: Plan): string {
  if (drained === null || drained.length === 0) return 'Nothing has changed on the nodes.';
  const which = drained.length === hosts.length ? 'the nodes' : `${drained.length} of them`;
  return `BBUI drained ${which}, and did not start the maintenance.`;
}

/** What BBUI does once a plan that it missed is started. */
export function startNowText({ kind, drained }: Plan): string {
  if (drained !== null) return 'BBUI starts their maintenance at once.';
  if (kind === 'drain') return 'BBUI drains them at once.';
  return 'BBUI drains them at once, then starts their maintenance.';
}

/** Whether BBUI is known to run no plan now: an account that fails, or no server at work. */
export const isIdle = ({ running, fault }: PlanRunner): boolean =>
  fault !== null || running === false;

/** Why a node of a plan that is over is in its `held`. */
export type HeldWhy = 'out' | 'refused' | 'failed' | 'back' | 'unknown';

export const HELD_LABELS: Record<HeldWhy, string> = {
  out: 'Still out of production',
  refused: 'Refused by Slurm',
  failed: 'In production, but a step failed on it',
  back: 'Back in production',
  unknown: 'Held at the end',
};

/**
 * The held nodes of a plan by why, from what the packs say of them now: a step can fail on the way
 * out and on the way back, and the plan does not say which. `slurmKnown` is `isSlurmKnown` of the
 * snapshot.
 */
export function heldGroups(
  plan: Plan,
  hosts: readonly Host[],
  slurmKnown: boolean
): { why: HeldWhy; hosts: string[] }[] {
  const names = new Set(plan.held);
  const byName = new Map(hosts.filter((h) => names.has(h.name)).map((h) => [h.name, h]));
  const failed = new Set(plan.failed);
  const whyOf = (name: string): HeldWhy => {
    const host = byName.get(name);
    if (host === undefined) return 'unknown';
    const { supervision, slurm } = host.packs;
    // A pack that is old, or has never answered, says nothing. The other can still say it is out.
    const isSlurmSilent = !slurmKnown || slurm === 'unknown';
    const isOut = !isSlurmSilent && (host.slurm === 'drain' || host.slurm === 'down');
    if (isOut && isRefusal(host.slurmReason)) return 'refused';
    if (isOut || inMaintenance(host)) return 'out';
    if (supervision === 'unknown' || isSlurmSilent) return 'unknown';
    return failed.has(name) ? 'failed' : 'back';
  };
  const groups = new Map<HeldWhy, string[]>();
  for (const name of plan.held) {
    const why = whyOf(name);
    const group = groups.get(why);
    if (group === undefined) groups.set(why, [name]);
    else group.push(name);
  }
  return (Object.keys(HELD_LABELS) as HeldWhy[]).flatMap((why) => {
    const held = groups.get(why);
    return held === undefined ? [] : [{ why, hosts: held }];
  });
}
