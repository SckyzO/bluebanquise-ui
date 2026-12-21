// BBUI's planned maintenances, as the world plays the store's backend (store design, section 7;
// Operations spec, section 9). A plan drains its Slurm nodes, starts their maintenance and brings
// them back at its times, on world timers, as `bbui`; what a plan takes out, it brings back, and
// only that. All its state lives in the world, so Reset cluster rebuilds it. It draws no random
// number until a step calls a pack, which draws its job id.
import { actionName } from '../data/actionNames';
import type { ActionJob } from '../data/model';
import { fold } from '../data/nodeset';
import {
  NO_SLURM_NODE,
  drainFrom,
  planConflict,
  type PlanInput,
  type PlanKind,
} from '../data/plans';
import {
  STORE_TEXT_MAX,
  assigneeError,
  drainReasonMax,
  planSuffix,
  planWindowError,
  validateReason,
} from '../data/validate';
import { write } from './bbui';
import { busyHosts } from './jobs';
import { drain, resume } from './slurm-actions';
import { maintStart, maintStop, probe } from './supervision';
import { after, host, type SimHost, type Step, type World } from './world';

/** The user BBUI's backend runs the plans as. */
const BBUI = 'bbui';
/** The user Supervision's on_fail drains a failing node as. */
const SUPERVISION = 'supervision';
// The pack actions' own names: a plan's start and return count as the people's do.
const START_MAINTENANCE = actionName('supervision', 'maintenance start');
const END_MAINTENANCE = actionName('supervision', 'maintenance stop');
const RESUME = actionName('slurm', 'resume');

/** A plan (`p-`), as the store keeps it. Times in ms since 1970. */
export interface SimPlan {
  id: string;
  kind: PlanKind;
  hosts: string[];
  reason: string;
  /** When it drains: never before it was made, and now when startPlanNow comes before it. */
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
  /** Goes up when its times move or it ends early: a timer of an older epoch does nothing. */
  epoch: number;
  /** Its own drain job, which its return waits for; null until it drains. */
  drainJob: string | null;
  /** The Probe now of its end, which its return waits for; null until its end. */
  probeJob: string | null;
  /** Its end or its cancel ran, and its return waits for its jobs: `planWorker` runs it then. */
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

// The failures of a step, by what the pack answered: the nodes it failed on.
type Failures = Map<string, string[]>;

// Files the nodes under why: a failure, or why a step left a node as it was.
function fileUnder(notes: Map<string, string[]>, why: string, names: string[]): void {
  if (names.length === 0) return;
  const list = notes.get(why);
  if (list === undefined) notes.set(why, [...names]);
  else list.push(...names);
}

const failedOn = (failures: Failures) => [...failures.values()].flat();

// How the steps sign: the reason, then " (plan p-3, alice)".
const signed = (plan: SimPlan) => `${plan.reason}${planSuffix(plan.id, plan.by)}`;

function record(
  w: World,
  plan: SimPlan,
  action: string,
  hosts: string[],
  text: string,
  by: string,
  { at = w.now, outSince }: { at?: number; outSince?: number } = {}
): void {
  write(w, {
    kind: 'plan',
    hosts: [...hosts],
    action,
    text,
    part: null,
    serial: null,
    ticket: null,
    by,
    at,
    plan: plan.id,
    ...(outSince === undefined ? {} : { outSince }),
  });
}

// What a step says after the signed reason: the nodes it left as they were, and those it failed on.
function noted(plan: SimPlan, left: Map<string, string[]>, failures: Failures): string {
  const notes = [
    ...[...left].map(
      ([why, names]) =>
        `Already ${why}, left as ${names.length === 1 ? 'it was' : 'they were'}: ${fold(names)}.`
    ),
    ...[...failures].map(([why, names]) => `Failed on ${fold(names)}: ${why.replace(/\.$/, '')}.`),
  ];
  return notes.length === 0 ? signed(plan) : `${signed(plan)}. ${notes.join(' ')}`;
}

// Sends one pack call as bbui, and gives its job and the nodes it took: a refusal fails every node
// of the call, a node the job refused at once fails alone. It never throws: a step runs in a world
// timer, where an exception would break the tick.
function send(
  names: string[],
  call: (names: string[]) => ActionJob,
  failures: Failures
): { job: ActionJob | null; took: string[] } {
  if (names.length === 0) return { job: null, took: [] };
  let job: ActionJob;
  try {
    job = call(names);
  } catch (e) {
    fileUnder(failures, e instanceof Error ? e.message : String(e), names);
    return { job: null, took: [] };
  }
  const took: string[] = [];
  for (const name of names) {
    const result = job.results[name];
    if (result?.ok === false) fileUnder(failures, result.detail, [name]);
    else took.push(name);
  }
  return { job, took };
}

const BUSY = 'already in a running job';

// A Slurm call leaves out the nodes a running job of the pack holds, which the pack would refuse
// with the whole call.
function sendToSlurm(
  w: World,
  names: string[],
  call: (names: string[]) => ActionJob,
  failures: Failures
): { job: ActionJob | null; took: string[] } {
  const busy = new Set(busyHosts(w, 'slurm', names));
  fileUnder(failures, BUSY, [...busy]);
  return send(
    names.filter((name) => !busy.has(name)),
    call,
    failures
  );
}

// Whether a node is still as the plan left it: drained, or in maintenance, by bbui with the plan's
// signed reason. The plan leaves a node changed since: a person's is theirs, and counts as back.
const drainedByPlan = (h: SimHost, plan: SimPlan) =>
  h.slurm?.drain === true && h.slurm.reason === `[${BBUI}] ${signed(plan)}`;
const inPlanMaintenance = (h: SimHost, plan: SimPlan) =>
  h.sup.maintenance?.by === BBUI && h.sup.maintenance.reason === signed(plan);
// Whether Supervision drained the node since, and no one put it in maintenance after: its on_fail
// drains a failing node out of maintenance, under its own name. That node has not come back.
const drainedBySupervision = (h: SimHost) =>
  h.slurm?.drain === true &&
  h.slurm.reason.startsWith(`[${SUPERVISION}] `) &&
  h.sup.maintenance === null;

// The nodes of `names` a step acts on: a node a step failed on goes no further, and a node already
// in maintenance, or drained by someone else, is left as it was, under why.
function toActOn(w: World, plan: SimPlan, names: string[], left: Map<string, string[]>): string[] {
  const failed = new Set(plan.failed);
  return names.filter((name) => {
    if (failed.has(name)) return false;
    const h = host(w, name);
    const why =
      h.sup.maintenance !== null
        ? 'in maintenance'
        : h.slurm?.drain === true && !drainedByPlan(h, plan)
          ? 'drained'
          : null;
    if (why !== null) fileUnder(left, why, [name]);
    return why === null;
  });
}

// A node back from its probe: every check passes, and no error is latched.
const passes = (h: SimHost) => Object.keys(h.sup.failed).length === 0 && !h.sup.latched;

// The drain: the plan's Slurm nodes, as bbui.
function drainStep(w: World, plan: SimPlan): void {
  plan.drainRan = true;
  const slurm = plan.hosts.filter((name) => host(w, name).slurm !== null);
  if (slurm.length === 0) {
    // A maintenance of nodes that are not Slurm nodes: nothing to drain.
    w.bbui.revision++;
    return;
  }
  const left = new Map<string, string[]>();
  const failures: Failures = new Map();
  const targets = toActOn(w, plan, slurm, left);
  const sent = sendToSlurm(w, targets, (names) => drain(w, names, signed(plan), BBUI), failures);
  plan.drained = sent.took;
  plan.drainJob = sent.job?.id ?? null;
  plan.failed.push(...failedOn(failures));
  record(w, plan, 'drained', slurm, noted(plan, left, failures), BBUI);
}

// The start: maintenance on every node, as bbui, under the pack action's name, so the band counts
// it as a maintenance started; and the plan runs. A start that put no node in maintenance, a Drain
// only one among them, started none: it writes no entry the band would count.
function startStep(w: World, plan: SimPlan): void {
  plan.state = 'running';
  const left = new Map<string, string[]>();
  const failures: Failures = new Map();
  if (plan.kind !== 'drain') {
    const targets = toActOn(w, plan, plan.hosts, left);
    const start = (names: string[]) => maintStart(w, names, signed(plan), BBUI);
    plan.maintained = send(targets, start, failures).took;
    plan.failed.push(...failedOn(failures));
  }
  if (plan.maintained.length === 0) w.bbui.revision++;
  else record(w, plan, START_MAINTENANCE, plan.hosts, noted(plan, left, failures), BBUI);
}

// The end: Probe now on the nodes still in the plan's maintenance, then the finish, once that job
// and the plan's drain have ended. A node whose probe was refused fails.
function endStep(w: World, plan: SimPlan): void {
  const failures: Failures = new Map();
  const probed = plan.maintained.filter((name) => inPlanMaintenance(host(w, name), plan));
  plan.probeJob = send(probed, (names) => probe(w, names, BBUI), failures).job?.id ?? null;
  plan.failed.push(...failedOn(failures));
  returnWhenIdle(w, plan, failures);
}

const running = (w: World, job: string | null) =>
  job !== null && w.actions.some((j) => j.id === job && j.state === 'running');

// A job of the plan still runs: its drain, which drains a node every 160 ms, or its end's probe. The
// jobs cap drops a job only once it has ended.
const busyPlan = (w: World, plan: SimPlan) =>
  running(w, plan.drainJob) || running(w, plan.probeJob);

// The return of an end or a cancel: now when no job of the plan runs, else by `planWorker` once
// they ended (Decision 12), so a node still being drained is brought back too.
function returnWhenIdle(w: World, plan: SimPlan, failures: Failures): void {
  plan.returning = true;
  if (busyPlan(w, plan)) w.bbui.revision++;
  else runReturn(w, plan, failures);
}

function runReturn(w: World, plan: SimPlan, failures: Failures): void {
  plan.returning = false;
  if (plan.state === 'cancelled') plan.held = inPlanOrder(plan, bringBack(w, plan, failures));
  else finish(w, plan, failures);
}

// The plan's nodes among these, in its order.
function inPlanOrder(plan: SimPlan, names: string[]): string[] {
  const set = new Set(names);
  return plan.hosts.filter((name) => set.has(name));
}

/**
 * The return (store design, section 7), on what the plan took out itself and only while it is still
 * as the plan left it: End maintenance on the nodes still in its maintenance whose checks all pass
 * with no latched error, then Resume on the nodes it still holds drained, once out of maintenance.
 * A node a person brought back, drained again or put in maintenance since is theirs: it counts as
 * back. A node it drained that Supervision drained again since, out of maintenance, failed: it has
 * not come back. Both entries carry the drain time, when the nodes went out. Gives the nodes that
 * did not come back.
 */
function bringBack(w: World, plan: SimPlan, failures: Failures): string[] {
  const text = signed(plan);
  const outSince = plan.drainAt;
  const failed = new Set(plan.failed);
  const inMaintenance = plan.maintained.filter((name) => inPlanMaintenance(host(w, name), plan));
  const passing = inMaintenance.filter((name) => !failed.has(name) && passes(host(w, name)));
  const stop = (names: string[]) => maintStop(w, names, text, BBUI);
  const stopped = new Set(send(passing, stop, failures).took);
  if (stopped.size > 0) record(w, plan, END_MAINTENANCE, [...stopped], text, BBUI, { outSince });
  const back = plan.drained.filter((name) => {
    const h = host(w, name);
    return drainedByPlan(h, plan) && h.sup.maintenance === null;
  });
  const resumed = sendToSlurm(w, back, (names) => resume(w, names, BBUI), failures).took;
  if (resumed.length > 0) record(w, plan, RESUME, resumed, text, BBUI, { outSince });
  const failing = plan.drained.filter((name) => drainedBySupervision(host(w, name)));
  return [...inMaintenance.filter((name) => !stopped.has(name)), ...failing, ...failedOn(failures)];
}

// The finish of its end: the return, then the plan ends, or is held with the nodes that did not
// come back and those a step failed on.
function finish(w: World, plan: SimPlan, failures: Failures): void {
  plan.held = inPlanOrder(plan, [...plan.failed, ...bringBack(w, plan, failures)]);
  plan.state = plan.held.length > 0 ? 'held' : 'ended';
  const hosts = plan.state === 'held' ? plan.held : plan.hosts;
  record(w, plan, plan.state, hosts, noted(plan, new Map(), failures), BBUI);
}

/**
 * Puts the plan's steps still to come on world timers. A step runs only if the plan is still in the
 * state it expects and of the same epoch, so a cancelled or moved plan's timers do nothing. Timers
 * due at the same time run in call order: the drain goes before the start.
 */
function schedulePlan(w: World, plan: SimPlan): void {
  const { epoch } = plan;
  const at = (due: number, state: SimPlan['state'], step: (w: World, plan: SimPlan) => void) =>
    after(w, due - w.now, (world) => {
      if (plan.epoch === epoch && plan.state === state) step(world, plan);
    });
  if (!plan.drainRan) at(plan.drainAt, 'scheduled', drainStep);
  if (plan.state === 'scheduled') at(plan.startsAt, 'scheduled', startStep);
  at(plan.endsAt, 'running', endStep);
}

function planOf(w: World, id: string): SimPlan {
  const plan = w.bbui.plans.find((p) => p.id === id);
  if (plan === undefined) throw new Error(`There is no plan ${id}.`);
  return plan;
}

// The drain's own check, on the text it will send with the plan's real id: a reason the drain would
// refuse is refused now, not hours later in a timer. The reason alone goes first, against what is
// left of the limit, so the message counts what was typed.
function reasonError(reason: string, id: string, author: string): string | null {
  const suffix = planSuffix(id, author);
  const dash = { noLeadingDash: true };
  return (
    validateReason(reason, drainReasonMax(BBUI) - [...suffix].length, dash) ??
    validateReason(`${reason.trim()}${suffix}`, drainReasonMax(BBUI), dash)
  );
}

// "2026-12-17 08:00", from the ISO form: never the machine's zone.
const minute = (at: number) => new Date(at).toISOString().slice(0, 16).replace('T', ' ');

// The refusal of an overlap, in UTC, with the window the check counted: from the drain.
function overlapMessage(plan: SimPlan, name: string): string {
  const from = minute(plan.drainAt);
  const to = minute(plan.endsAt);
  const end = to.slice(0, 10) === from.slice(0, 10) ? to.slice(11) : to;
  return `${name} is in "${plan.reason}" from ${from} to ${end} UTC.`;
}

/**
 * Plans a maintenance by `user`, its author, and puts its steps on world timers. A drain time in
 * the past is kept as now: it drains at once. Writes `created` by the author at `at`. Throws, and
 * changes nothing, for no node or an unknown one, no user, times, a name or a reason the checks
 * refuse, a Drain only plan with no Slurm node, or a node another plan holds in that window.
 */
export function createPlan(w: World, input: PlanInput, user: string, at = w.now): SimPlan {
  const hosts = [...new Set(input.hosts)];
  if (hosts.length === 0) throw new Error('A plan needs a node.');
  for (const name of hosts) host(w, name);
  if (user.trim() === '') throw new Error('A plan needs a user.');
  const id = `p-${w.bbui.nextId}`;
  const refused =
    planWindowError(input, w.now) ??
    assigneeError(input.assignee) ??
    reasonError(input.reason, id, user);
  if (refused !== null) throw new Error(refused);
  const isSlurm = (name: string) => host(w, name).slurm !== null;
  const conflict = planConflict(w.bbui.plans, { ...input, hosts }, isSlurm, w.now);
  if (conflict?.type === 'no-slurm') throw new Error(NO_SLURM_NODE);
  if (conflict?.type === 'overlap') {
    throw new Error(overlapMessage(planOf(w, conflict.plan), conflict.host));
  }
  const drainAt = drainFrom(input.drainAt, w.now);

  w.bbui.nextId++;
  const plan: SimPlan = {
    id,
    kind: input.kind,
    hosts,
    reason: input.reason.trim(),
    drainAt,
    startsAt: input.startsAt,
    endsAt: input.endsAt,
    assignee: input.assignee.trim(),
    by: user,
    createdAt: at,
    state: 'scheduled',
    held: [],
    cancelledAt: null,
    epoch: 0,
    drainJob: null,
    probeJob: null,
    returning: false,
    drainRan: false,
    drained: [],
    maintained: [],
    failed: [],
  };
  w.bbui.plans.push(plan);
  record(w, plan, 'created', hosts, plan.reason, user, { at });
  schedulePlan(w, plan);
  return plan;
}

// A person's write on a plan: a user, and a reason the store keeps.
function checkWrite(reason: string, user: string): void {
  if (user.trim() === '') throw new Error('A plan change needs a user.');
  const error = validateReason(reason, STORE_TEXT_MAX);
  if (error !== null) throw new Error(error);
}

// End now, by a person or the Director: a running plan whose end has not run yet.
function endable(plan: SimPlan): void {
  if (plan.state !== 'running') {
    throw new Error(`Plan ${plan.id} is ${plan.state}: only a running plan can be ended.`);
  }
  if (plan.returning) throw new Error(`Plan ${plan.id} is already ending.`);
}

/**
 * Cancels a scheduled plan: `cancelled` by the user, with the reason they typed. Its timers do
 * nothing from now on, and a plan that drained already resumes the nodes it drained, once its drain
 * has ended. Throws, and changes nothing, for an unknown plan, no user or reason, or a plan that is
 * not scheduled.
 */
export function cancelPlan(w: World, id: string, reason: string, user: string): void {
  const plan = planOf(w, id);
  checkWrite(reason, user);
  if (plan.state !== 'scheduled') {
    throw new Error(`Plan ${id} is ${plan.state}: only a scheduled plan can be cancelled.`);
  }
  plan.state = 'cancelled';
  plan.cancelledAt = w.now;
  plan.epoch++;
  record(w, plan, 'cancelled', plan.hosts, reason.trim(), user);
  returnWhenIdle(w, plan, new Map());
}

/**
 * End now: `end now` by the user, with the reason they typed, then the plan's end at once, and its
 * return once the plan's jobs have ended; its end time becomes now. Throws, and changes nothing,
 * for an unknown plan, no user or reason, or a plan that is not running or is ending already.
 */
export function endPlan(w: World, id: string, reason: string, user: string): void {
  const plan = planOf(w, id);
  checkWrite(reason, user);
  endable(plan);
  plan.endsAt = w.now;
  plan.epoch++;
  record(w, plan, 'end now', plan.hosts, reason.trim(), user);
  endStep(w, plan);
}

// A plan whose times moved: its old timers do nothing, and the board shows the new times.
function moved(w: World, plan: SimPlan): void {
  plan.epoch++;
  w.bbui.revision++;
  schedulePlan(w, plan);
}

/**
 * The Director's "The plan starts": the start of a scheduled plan moves to now, and its drain too
 * when it had not run, so it drains first. A world-only effect: no entry, the revision moves.
 */
export function startPlanNow(w: World, id: string): void {
  const plan = planOf(w, id);
  if (plan.state !== 'scheduled') {
    throw new Error(`Plan ${id} is ${plan.state}: only a scheduled plan can start now.`);
  }
  if (!plan.drainRan) plan.drainAt = w.now;
  plan.startsAt = w.now;
  moved(w, plan);
}

/** The Director's "The plan ends": the end of a running plan moves to now, as `startPlanNow`. */
export function endPlanNow(w: World, id: string): void {
  const plan = planOf(w, id);
  endable(plan);
  plan.endsAt = w.now;
  moved(w, plan);
}

/**
 * The plans' part of the store's worker, a step of the tick just before `bbuiWorker`: the return of
 * a plan that ended or was cancelled runs once its jobs have ended. Draws nothing while no plan
 * returns.
 */
export const planWorker: Step = (w) => {
  for (const plan of w.bbui.plans) {
    if (plan.returning && !busyPlan(w, plan)) runReturn(w, plan, new Map());
  }
};
