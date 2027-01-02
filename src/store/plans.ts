// The plan state machine: which step of a plan is due, why a cancel or an End now is refused, the
// nodes a step acts on, what the return brings back and how the plan finishes. It reads the nodes as
// `PlanNode`s and sends nothing: the caller calls the packs. It also makes the plan and its entries.
import { actionName } from '../data/actionNames';
import type { ProbeResult } from '../data/model';
import { fold } from '../data/nodeset';
import type { downOf } from '../data/normalize/slurmNodes';
import { drainFrom, isLivePlan, type PlanInput, type PlanKind } from '../data/plans';
import { uncheckedErrors } from '../data/production';
import { supervisionReason } from '../data/slurmReason';
import { planSuffix, STORE_TEXT_MAX } from '../data/validate';
import { minute, NO_FIELDS, type StoreEntry } from './entries';

/** The user BBUI's backend runs the plans as. */
export const PLAN_USER = 'bbui';

/** Before the number of a plan's id. */
export const PLAN_PREFIX = 'p-';

/** A plan's id as its row gives it, its number apart: no `p-01`, and no number over 15 digits. */
export const PLAN_ID = /^p-([1-9]\d{0,14})$/;

/** A plan (`p-`), as the store keeps it. Times in ms since 1970. */
export interface StorePlan {
  id: string;
  kind: PlanKind;
  hosts: string[];
  reason: string;
  /** When it drains: never before it was made, and moved to now when the plan starts early. */
  drainAt: number;
  startsAt: number;
  /** End now moves it to the moment the plan ended, unless it had passed. */
  endsAt: number;
  /** Who intervenes. */
  assignee: string;
  /** Its author. */
  by: string;
  createdAt: number;
  /** `waiting`: its drain or its start was missed, and a person starts it now or cancels it. */
  state: 'scheduled' | 'waiting' | 'running' | 'ended' | 'held' | 'cancelled';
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

/** The plan that `checkPlan` let pass, on the nodes it gave. A drain time in the past is now. */
export const newPlan = (
  input: PlanInput,
  id: string,
  hosts: string[],
  user: string,
  now: number
): StorePlan => ({
  id,
  kind: input.kind,
  hosts,
  reason: input.reason.trim(),
  drainAt: drainFrom(input.drainAt, now),
  startsAt: input.startsAt,
  endsAt: input.endsAt,
  assignee: input.assignee.trim(),
  by: user,
  createdAt: now,
  state: 'scheduled',
  held: [],
  cancelledAt: null,
  returning: false,
  drainRan: false,
  drained: [],
  maintained: [],
  failed: [],
});

/** The entry of a plan's event, with no id yet. */
export const planEvent = (
  plan: StorePlan,
  hosts: string[],
  action: string,
  text: string,
  by: string,
  at: number
): Omit<StoreEntry, 'id'> => ({
  kind: 'plan',
  hosts: [...hosts],
  action,
  text,
  ...NO_FIELDS,
  by,
  at,
  plan: plan.id,
});

/** A step a plan runs at its time: its drain, its start, its end. */
export type PlanStep = 'drain' | 'start' | 'end';

/**
 * The step of the plan due at `now`, or null. A scheduled plan drains from its drain time, then
 * starts from its start once its drain ran; a running plan ends from its end, once: not while it
 * returns. A waiting, ended, held or cancelled plan has no step due.
 */
export function dueStep(plan: StorePlan, now: number): PlanStep | null {
  if (plan.state === 'scheduled') {
    if (!plan.drainRan) return now >= plan.drainAt ? 'drain' : null;
    return now >= plan.startsAt ? 'start' : null;
  }
  if (plan.state === 'running' && !plan.returning && now >= plan.endsAt) return 'end';
  return null;
}

/** How late a drain or a start still runs, ms. */
export const CATCH_UP_MS = 15 * 60_000;

/** What the store's worker does with a plan: it runs a step, leaves it to a person, or gives it up. */
export type PlanMove =
  | { type: 'run'; step: PlanStep; late: number }
  | { type: 'wait'; step: 'drain' | 'start'; dueAt: number }
  | { type: 'expire' };

/** Why a plan whose end passes before its start is cancelled. */
export const NOT_STARTED = 'Not started before its end';

/** A time without BBUI, as a reason within the entry of a plan that was not started. */
export const downFromTo = ({ from, to }: { from: number; to: number }) =>
  `BBUI was down from ${minute(from)} to ${minute(to)} UTC`;

/** The failures of a step, by what the pack answered: the nodes it failed on. */
export type Failures = Map<string, string[]>;

/** The most characters of a node set in a text that is too long to give them all. */
const SET_MAX = 100;

/**
 * What `write` gives with its node sets in full or, when that is too long for the store, with the
 * long ones counted: a text that is cut at its end would lose the last reasons.
 */
function withSets(write: (named: (names: string[]) => string) => string): string {
  const text = write(fold);
  if (text.length <= STORE_TEXT_MAX) return text;
  return write((names) => {
    const set = fold(names);
    return set.length <= SET_MAX ? set : `${names.length} nodes`;
  });
}

// "a", "a, and b", "a, b, and c": a reason may have a comma of its own.
const listed = (reasons: readonly string[]) =>
  reasons.length < 2
    ? reasons.join('')
    : `${reasons.slice(0, -1).join(', ')}, and ${reasons.at(-1)}`;

/**
 * What the entry of a plan that was not started says: when its step was due, then `reasons`, and what
 * held its nodes, each with the nodes it held. One that held them all names none: the entry is on them.
 */
export function notStartedText(
  { hosts }: Pick<StorePlan, 'hosts'>,
  dueAt: number,
  reasons: readonly string[],
  holds: Failures = new Map()
): string {
  const due = `Not started: due at ${minute(dueAt)} UTC`;
  if (reasons.length + holds.size === 0) return due;
  return withSets((named) => {
    const held = [...holds].map(([why, names]) =>
      names.length === hosts.length ? why : `${why} (${named(names)})`
    );
    return `${due}, ${listed([...reasons, ...held])}`;
  });
}

/**
 * The time before which the plan has missed nothing: its drain still ran, or another plan still had
 * one of its nodes. null for neither.
 */
export function readyAt(row: { drainEnded: number | null; freedAt: number | null }): number | null {
  const { drainEnded, freedAt } = row;
  if (drainEnded === null || freedAt === null) return drainEnded ?? freedAt;
  return Math.max(drainEnded, freedAt);
}

/**
 * What the worker does with the plan at `now`, or null. The drain and the start are late from their
 * time or from `ready`, which `readyAt` gives, the later of the two. The end runs however late, and so
 * does the start of a Drain only plan, even past its end: its drain has taken its nodes out, and the
 * start changes nothing on them.
 */
export function nextMove(plan: StorePlan, now: number, ready: number | null): PlanMove | null {
  const { state, drainAt, startsAt, endsAt } = plan;
  const step = dueStep(plan, now);
  if (step === 'start' && plan.kind === 'drain') return { type: 'run', step, late: now - startsAt };
  if ((state === 'scheduled' || state === 'waiting') && now >= endsAt) return { type: 'expire' };
  if (step === null) return null;
  if (step === 'end') return { type: 'run', step, late: now - endsAt };
  const planned = step === 'drain' ? drainAt : startsAt;
  const dueAt = Math.max(planned, ready ?? planned);
  const late = now - dueAt;
  return late <= CATCH_UP_MS ? { type: 'run', step, late } : { type: 'wait', step, dueAt };
}

/** Whether the plan has nodes to give back: it returns, or its end has passed and has not run yet. */
export const givesBack = (plan: StorePlan, now: number): boolean =>
  plan.returning || (isLivePlan(plan) && now >= plan.endsAt);

/**
 * Whether the drain or the start that is due in the plan waits for one of `plans` to give back a node
 * they share. One plan may end as the other drains: the second would leave the node as it is, and the
 * first would then bring it back. An end waits for nobody, nor does a plan whose end has passed: two
 * of them would wait for each other.
 */
export function waitsForNodes(plan: StorePlan, plans: readonly StorePlan[], now: number): boolean {
  if (now >= plan.endsAt || dueStep(plan, now) === null) return false;
  const others = plans.filter((other) => other.id !== plan.id && givesBack(other, now));
  if (others.length === 0) return false;
  const mine = new Set(plan.hosts);
  return others.some(({ hosts }) => hosts.some((host) => mine.has(host)));
}

/** Why a cancel is refused, or null: a plan that runs or is over cannot be cancelled. */
export function cancelRefusal(plan: StorePlan): string | null {
  if (plan.state === 'scheduled' || plan.state === 'waiting') return null;
  return `Plan ${plan.id} is ${plan.state}: only a scheduled or waiting plan can be cancelled.`;
}

/**
 * Why Start now is refused, or null: the other plans start at their time, and a waiting one whose end
 * has passed is given up at the worker's next tick.
 */
export function startRefusal(plan: StorePlan, now: number): string | null {
  if (plan.state !== 'waiting') {
    return `Plan ${plan.id} is ${plan.state}: only a waiting plan can be started.`;
  }
  return now < plan.endsAt ? null : `The end of plan ${plan.id} has passed: it cannot be started.`;
}

/** The plan as Start now leaves it: what it missed is due now, and its end does not move. */
export const startedNow = (
  plan: StorePlan,
  now: number
): Pick<StorePlan, 'state' | 'drainAt' | 'startsAt'> => ({
  state: 'scheduled',
  drainAt: plan.drainRan ? plan.drainAt : now,
  startsAt: now,
});

/**
 * The plan as End now leaves it: its end is now. One that has passed stays, so that the return says
 * how late it is.
 */
export const endedNow = (plan: StorePlan, now: number): Pick<StorePlan, 'endsAt'> => ({
  endsAt: Math.min(plan.endsAt, now),
});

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
   * Slurm's reason of a node that reboots, whose state then says nothing of a drain; null when it does
   * not reboot.
   */
  reboot: string | null;
  /** Why Slurm has the node down (`downOf`); null when it does not. */
  down: ReturnType<typeof downOf>;
  /** Whether Slurm refused it as it registered (`isRefused`), and holds it out for that since. */
  refused: boolean;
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
  return withSets((named) => {
    const notes = [
      ...[...left].map(
        ([why, names]) =>
          `Already ${why}, left as ${names.length === 1 ? 'it was' : 'they were'}: ${named(names)}.`
      ),
      ...[...failures].map(
        ([why, names]) => `Failed on ${named(names)}: ${why.replace(/\.$/, '')}.`
      ),
    ];
    return notes.length === 0 ? signed(plan) : `${signed(plan)}. ${notes.join(' ')}`;
  });
}

/** The plan's nodes among these, in its order. */
export function inPlanOrder(plan: StorePlan, names: string[]): string[] {
  const set = new Set(names);
  return plan.hosts.filter((name) => set.has(name));
}

// Whether a node is still as the plan left it: drained, or in maintenance, by bbui with the plan's
// signed reason. Slurm adds " : <message>" to the reason of a drained node that it loses, or that
// rebooted. The plan leaves a node changed since: a person's is theirs, and counts as back.
export function drainedByPlan(node: Pick<PlanNode, 'drain' | 'reboot'>, plan: StorePlan): boolean {
  const own = `[${PLAN_USER}] ${signed(plan)}`;
  const reason = drainReasonOf(node);
  return reason !== null && (reason === own || reason.startsWith(`${own} : `));
}
// Why Slurm holds the node drained. For one that reboots, the reason is all that is left of the drain.
// Slurm may keep the one of a drain that is over: such a node goes in maintenance with the others, and
// comes back with them.
const drainReasonOf = ({ drain, reboot }: Pick<PlanNode, 'drain' | 'reboot'>) => drain ?? reboot;
export const inPlanMaintenance = (
  { maintenance }: Pick<PlanNode, 'maintenance'>,
  plan: StorePlan
): boolean => maintenance?.by === PLAN_USER && maintenance.reason === signed(plan);
// Whether Supervision or Slurm took out, since, a node the plan drained, and no one put it in
// maintenance after: the on_fail of Supervision drains a failing node out of maintenance, under its
// own name, and Slurm refuses one that a repair left with less memory. That node has not come back.
const isOutAgain = (node: PlanNode) =>
  (supervisionReason(drainReasonOf(node) ?? '') !== null || node.refused) &&
  node.maintenance === null;

/**
 * The nodes of `names` a step acts on: a node a step failed on goes no further, and a node already
 * in maintenance, or drained by someone else, is left as it was, under why. So is one that is down,
 * unless it only does not answer. So is one that the plan drained and that is not drained any more: a
 * person has resumed it, and it is theirs. One that reboots with the reason of somebody else is theirs
 * too, back in service or not: Slurm does not say. One that Slurm refuses since the plan drained it is
 * still the plan's: Slurm wrote over the reason, and not a person.
 * `isRead`: whether Slurm says how the node is since that drain. Without its word, nobody has.
 */
export function stepTargets(
  plan: StorePlan,
  names: readonly string[],
  nodeOf: (name: string) => PlanNode,
  left: Map<string, string[]>,
  isRead: (name: string) => boolean
): string[] {
  const failed = new Set(plan.failed);
  const drained = new Set(plan.drained);
  const whyLeft = (name: string, node: PlanNode): string | null => {
    if (node.maintenance !== null) return 'in maintenance';
    if (drainedByPlan(node, plan)) return null;
    if (node.refused && drained.has(name)) return null;
    if (node.drain !== null) return 'drained';
    if (node.down === 'other') return 'down';
    if (!drained.has(name) || !isRead(name)) return null;
    if (node.reboot !== null) return 'rebooting';
    return node.down === 'silent' ? 'resumed' : 'back in service';
  };
  return names.filter((name) => {
    if (failed.has(name)) return false;
    const why = whyLeft(name, nodeOf(name));
    if (why !== null) fileUnder(left, why, [name]);
    return why === null;
  });
}

/**
 * The action of the entry of a drain or a start that `took` nodes took, null for no entry. A step that
 * no node took and that failed on some has done nothing. Nor has a start that no node took: the entry
 * of the drain names the nodes that others held, but only the start knows of those they changed since.
 */
export function stepAction(
  plan: StorePlan,
  step: 'drain' | 'start',
  took: number,
  left: ReadonlyMap<string, string[]>,
  failures: Failures
): string | null {
  if (took === 0 && failures.size > 0) return 'failed';
  if (step === 'drain') return 'drained';
  if (took > 0) return actionName('supervision', 'maintenance start');
  const drained = new Set(plan.drained);
  return [...left.values()].flat().some((name) => drained.has(name)) ? 'not started' : null;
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
 * The nodes the plan drained that Supervision drained again since, or that Slurm refuses, out of
 * maintenance, in the order the plan drained them: they have not come back. Read once the Resume has
 * run.
 */
export function outAgain(plan: StorePlan, nodeOf: (name: string) => PlanNode): string[] {
  return plan.drained.filter((name) => isOutAgain(nodeOf(name)));
}

/**
 * Why a node is not back once the return has run, when no call for it failed. Still in the maintenance
 * of the plan, it has not passed its checks.
 */
export function whyOut(node: PlanNode, plan: StorePlan): string {
  if (inPlanMaintenance(node, plan)) return 'its checks did not pass';
  if (!isOutAgain(node)) return 'it is still drained';
  return node.refused ? 'Slurm refuses it' : 'Supervision has drained it again';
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
