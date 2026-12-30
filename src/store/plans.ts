// The plan state machine (store design, section 7): which step of a plan is due, why a cancel or an
// End now is refused, the nodes a step acts on, what the return brings back and how the plan
// finishes. It reads the nodes as `PlanNode`s and sends nothing: the caller calls the packs.
import type { ProbeResult } from '../data/model';
import { fold } from '../data/nodeset';
import type { PlanKind } from '../data/plans';
import { uncheckedErrors } from '../data/production';
import { supervisionReason } from '../data/slurmReason';
import { planSuffix } from '../data/validate';

/** The user BBUI's backend runs the plans as. */
export const PLAN_USER = 'bbui';

/** A plan (`p-`), as the store keeps it. Times in ms since 1970. */
export interface StorePlan {
  id: string;
  kind: PlanKind;
  hosts: string[];
  reason: string;
  /** When it drains: never before it was made, and moved to now when the plan starts early. */
  drainAt: number;
  startsAt: number;
  /** End now moves it to the moment the plan ended. */
  endsAt: number;
  /** Who intervenes. */
  assignee: string;
  /** Its author. */
  by: string;
  createdAt: number;
  state: 'scheduled' | 'running' | 'ended' | 'held' | 'cancelled';
  /** The nodes not brought back, or that a step failed on, once it finished. */
  held: string[];
  /** When it was cancelled, null otherwise: its end stays as planned, so the calendar keeps its slot. */
  cancelledAt: number | null;
  /** Its end or its cancel ran: its return waits for its jobs, then the store's worker runs it. */
  returning: boolean;
  /** Whether its drain step ran. */
  drainRan: boolean;
  /** The nodes it drained itself: the return resumes those it still holds drained. */
  drained: string[];
  /** The nodes it put in maintenance itself: the return probes those still in it. */
  maintained: string[];
  /** The nodes a step failed on: they go no further, and the plan holds them at its end. */
  failed: string[];
}

/** A step a plan runs at its time: its drain, its start, its end. */
export type PlanStep = 'drain' | 'start' | 'end';

/**
 * The step of the plan due at `now`, or null. A scheduled plan drains from its drain time, then
 * starts from its start once its drain ran; a running plan ends from its end, once: not while it
 * returns. An ended, held or cancelled plan has no step due.
 */
export function dueStep(plan: StorePlan, now: number): PlanStep | null {
  if (plan.state === 'scheduled') {
    if (!plan.drainRan) return now >= plan.drainAt ? 'drain' : null;
    return now >= plan.startsAt ? 'start' : null;
  }
  if (plan.state === 'running' && !plan.returning && now >= plan.endsAt) return 'end';
  return null;
}

/** Why a cancel is refused, or null: only a scheduled plan can be cancelled. */
export function cancelRefusal(plan: StorePlan): string | null {
  if (plan.state === 'scheduled') return null;
  return `Plan ${plan.id} is ${plan.state}: only a scheduled plan can be cancelled.`;
}

/** Why End now is refused, or null: a running plan whose end has not run yet can be ended. */
export function endRefusal(plan: StorePlan): string | null {
  if (plan.state !== 'running') {
    return `Plan ${plan.id} is ${plan.state}: only a running plan can be ended.`;
  }
  if (plan.returning) return `Plan ${plan.id} is already ending.`;
  return null;
}

/** What a step reads of a node. */
export interface PlanNode {
  /** Supervision's maintenance of the node, null when it is not in maintenance. */
  maintenance: { by: string; reason: string } | null;
  /**
   * Slurm's drain reason as the pack stores it, `[<user>] <reason>`; null when the node is not
   * drained or not a Slurm node.
   */
  drain: string | null;
  /**
   * No check fails and one passes at least, no error is latched, and what stopped the node was
   * checked again.
   */
  passes: boolean;
}

/** What the last pass of a node says, and what its past says of the probes it could not check. */
export interface PassFacts {
  /** How many probes failed, and how many passed. */
  failed: number;
  passed: number;
  notChecked: readonly Pick<ProbeResult, 'id' | 'lastChecked'>[];
  latched: boolean;
  /** Supervision's events of the host, null while they are not read. */
  events: Parameters<typeof uncheckedErrors>[0]['events'] | null;
  /** Why Slurm holds the node out, without what Slurm adds to it. Empty when it does not. */
  slurmReason: string;
  /** When its maintenance began, and when Slurm got its reason: null for one it is not in, or not known. */
  outSince: readonly (number | null)[];
  now: number;
}

/**
 * `PlanNode.passes`: no check fails and one passes at least, no error is latched, and no probe that
 * the pass could not check holds the node, by the rule of the host's page. null when only the events,
 * not read yet, can tell.
 */
export function passes(facts: PassFacts): boolean | null {
  const { failed, passed, notChecked, latched, events, slurmReason, outSince, now } = facts;
  if (failed > 0 || passed === 0 || latched) return false;
  if (notChecked.length === 0) return true;
  const { waits } = uncheckedErrors({
    events: events ?? [],
    notChecked,
    latched,
    slurmReason,
    outSince,
    now,
  });
  if (waits) return false;
  return events === null ? null : true;
}

/** How the steps sign: the reason, then " (plan p-3, alice)". */
export const signed = (plan: StorePlan) => `${plan.reason}${planSuffix(plan.id, plan.by)}`;

/** The failures of a step, by what the pack answered: the nodes it failed on. */
export type Failures = Map<string, string[]>;

/** Files the nodes under why: a failure, or why a step left a node as it was. */
export function fileUnder(notes: Map<string, string[]>, why: string, names: string[]): void {
  if (names.length === 0) return;
  const list = notes.get(why);
  if (list === undefined) notes.set(why, [...names]);
  else list.push(...names);
}

/** The nodes a step failed on. */
export const failedOn = (failures: Failures) => [...failures.values()].flat();

/** What a step says after the signed reason: the nodes it left as they were, and those it failed on. */
export function noted(plan: StorePlan, left: Map<string, string[]>, failures: Failures): string {
  const notes = [
    ...[...left].map(
      ([why, names]) =>
        `Already ${why}, left as ${names.length === 1 ? 'it was' : 'they were'}: ${fold(names)}.`
    ),
    ...[...failures].map(([why, names]) => `Failed on ${fold(names)}: ${why.replace(/\.$/, '')}.`),
  ];
  return notes.length === 0 ? signed(plan) : `${signed(plan)}. ${notes.join(' ')}`;
}

/** The plan's nodes among these, in its order. */
export function inPlanOrder(plan: StorePlan, names: string[]): string[] {
  const set = new Set(names);
  return plan.hosts.filter((name) => set.has(name));
}

// Whether a node is still as the plan left it: drained, or in maintenance, by bbui with the plan's
// signed reason. The plan leaves a node changed since: a person's is theirs, and counts as back.
const drainedByPlan = (node: PlanNode, plan: StorePlan) =>
  node.drain === `[${PLAN_USER}] ${signed(plan)}`;
export const inPlanMaintenance = (node: PlanNode, plan: StorePlan) =>
  node.maintenance?.by === PLAN_USER && node.maintenance.reason === signed(plan);
// Whether Supervision drained the node since, and no one put it in maintenance after: its on_fail
// drains a failing node out of maintenance, under its own name. That node has not come back.
const drainedBySupervision = (node: PlanNode) =>
  node.drain !== null && supervisionReason(node.drain) !== null && node.maintenance === null;

/**
 * The nodes of `names` a step acts on: a node a step failed on goes no further, and a node already
 * in maintenance, or drained by someone else, is left as it was, under why.
 */
export function stepTargets(
  plan: StorePlan,
  names: readonly string[],
  nodeOf: (name: string) => PlanNode,
  left: Map<string, string[]>
): string[] {
  const failed = new Set(plan.failed);
  return names.filter((name) => {
    if (failed.has(name)) return false;
    const node = nodeOf(name);
    const why =
      node.maintenance !== null
        ? 'in maintenance'
        : node.drain !== null && !drainedByPlan(node, plan)
          ? 'drained'
          : null;
    if (why !== null) fileUnder(left, why, [name]);
    return why === null;
  });
}

/**
 * The return's End maintenance: the nodes the plan put in maintenance that are still in its
 * maintenance, and among them those no step failed on whose checks pass.
 */
export function toEndMaintenance(
  plan: StorePlan,
  nodeOf: (name: string) => PlanNode
): { inMaintenance: string[]; passing: string[] } {
  const failed = new Set(plan.failed);
  const inMaintenance = plan.maintained.filter((name) => inPlanMaintenance(nodeOf(name), plan));
  const passing = inMaintenance.filter((name) => !failed.has(name) && nodeOf(name).passes);
  return { inMaintenance, passing };
}

/**
 * The return's Resume: the nodes the plan drained that it still holds drained, once out of
 * maintenance. Read once the End maintenance has run.
 */
export function toResume(plan: StorePlan, nodeOf: (name: string) => PlanNode): string[] {
  return plan.drained.filter((name) => {
    const node = nodeOf(name);
    return drainedByPlan(node, plan) && node.maintenance === null;
  });
}

/**
 * The nodes the plan drained that Supervision drained again since, out of maintenance, in the
 * order it drained them: they have not come back. Read once the Resume has run.
 */
export function heldBySupervision(plan: StorePlan, nodeOf: (name: string) => PlanNode): string[] {
  return plan.drained.filter((name) => drainedBySupervision(nodeOf(name)));
}

/**
 * How the plan finishes once its return has run: held with the nodes a step failed on and those
 * not back, in its order, else ended.
 */
export function finishOf(
  plan: StorePlan,
  notBack: readonly string[]
): { state: 'held' | 'ended'; held: string[] } {
  const held = inPlanOrder(plan, [...plan.failed, ...notBack]);
  return { state: held.length > 0 ? 'held' : 'ended', held };
}
