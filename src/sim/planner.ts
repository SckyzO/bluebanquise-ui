// BBUI's planned maintenances, as the world plays the store's backend. A plan drains its Slurm
// nodes, starts their maintenance and brings them back at its times, on world timers, as `bbui`;
// what a plan takes out, it brings back, and only that. All its state lives in the world, so Reset
// cluster rebuilds it. It draws no random number until a step calls a pack, which draws its job id.
import { actionName } from '../data/actionNames';
import { downOf, ownReason } from '../data/normalize/slurmNodes';
import type { PlanInput } from '../data/plans';
import { checkPlan, checkPlanChange, needPlan, needUser, planConflictError } from '../store/checks';
import { StoreError } from '../store/errors';
import {
  downFromTo,
  nextMove,
  NOT_STARTED,
  notStartedText,
  PLAN_PREFIX,
  PLAN_USER,
  cancelRefusal,
  dueStep,
  endedNow,
  endRefusal,
  failedOn,
  fileUnder,
  finishOf,
  outAgain,
  inPlanMaintenance,
  inPlanOrder,
  newPlan,
  noted,
  passes,
  planEvent,
  signed,
  startedNow,
  startRefusal,
  stepAction,
  stepTargets,
  toEndMaintenance,
  toResume,
  waitsForNodes,
  whyOut,
  type Failures,
  type PlanNode,
  type PlanStep,
  type StorePlan,
} from '../store/plans';
import { known, write } from './bbui';
import { busyHosts } from './jobs';
import { notResponding } from './slurm';
import { drain, resume } from './slurm-actions';
import { maintStart, maintStop, probe } from './supervision';
import { after, host, type SimHost, type SimAction, type Step, type World } from './world';

// The pack actions' own names: a plan's return counts as the people's do.
const END_MAINTENANCE = actionName('supervision', 'maintenance stop');
const RESUME = actionName('slurm', 'resume');

/** A plan as the world plays it: the store's, with its timers' epoch and the jobs its return waits for. */
export interface SimPlan extends StorePlan {
  /** Goes up when its times move or it ends early: a timer of an older epoch does nothing. */
  epoch: number;
  /** Its own drain job, which its return waits for; null until it drains. */
  drainJob: string | null;
  /** The Probe now of its end, which its return waits for; null until its end. */
  probeJob: string | null;
}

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
    ...planEvent(plan, hosts, action, text, by, at),
    ...(outSince === undefined ? {} : { outSince }),
  });
}

// Sends one pack call as bbui, and gives its job and the nodes it took: a refusal fails every node
// of the call, a node the job refused at once fails alone. It never throws: a step runs in a world
// timer, where an exception would break the tick.
function send(
  names: string[],
  call: (names: string[]) => SimAction,
  failures: Failures
): { job: SimAction | null; took: string[] } {
  if (names.length === 0) return { job: null, took: [] };
  let job: SimAction;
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
  call: (names: string[]) => SimAction,
  failures: Failures
): { job: SimAction | null; took: string[] } {
  const busy = new Set(busyHosts(w, 'slurm', names));
  fileUnder(failures, BUSY, [...busy]);
  return send(
    names.filter((name) => !busy.has(name)),
    call,
    failures
  );
}

// Whether the last pass of a node lets it come back. The world has its events at hand.
function hostPasses(w: World, h: SimHost): boolean {
  const failed = Object.keys(h.sup.failed).length;
  const notChecked = Object.keys(h.sup.notChecked).map((id) => {
    const last = h.sup.lastChecked[id];
    return { id, ...(last && { lastChecked: { ok: !last.error, at: last.at } }) };
  });
  const isOut = h.slurm !== null && (h.slurm.drain || h.slurm.down);
  return (
    passes({
      failed,
      passed: h.checks.probes.length - failed - notChecked.length,
      notChecked,
      latched: h.sup.latched,
      events: w.events.filter((e) => e.host === h.inv.name),
      slurmReason: isOut ? ownReason(h.slurm!.reason) : '',
      outSince: [h.sup.maintenance?.since ?? null, isOut ? h.slurm!.reasonAt : null],
      now: w.now,
    }) === true
  );
}

// What a step reads of a host: its maintenance, its drain reason and whether its checks pass.
function planNode(w: World, h: SimHost): PlanNode {
  // As a client reads it: a node that does not answer is down, with no reason until Slurm gives one.
  const isDown = h.slurm !== null && !h.slurm.drain && notResponding(w, h);
  const slurmReason = h.slurm?.down === true ? h.slurm.reason : '';
  return {
    maintenance: h.sup.maintenance,
    drain: h.slurm?.drain === true ? h.slurm.reason : null,
    // Nobody asks for a reboot with Slurm here, and Slurm refuses no node.
    reboot: null,
    refused: false,
    down: isDown ? downOf({ slurm: 'down', slurmReason }) : null,
    passes: hostPasses(w, h),
  };
}

// The world's nodes as a step reads them, each read off its host when asked.
const nodesOf = (w: World) => (name: string) => planNode(w, host(w, name));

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
  const targets = stepTargets(plan, slurm, nodesOf(w), left, () => true);
  const sent = sendToSlurm(
    w,
    targets,
    (names) => drain(w, names, signed(plan), PLAN_USER),
    failures
  );
  plan.drained = sent.took;
  plan.drainJob = sent.job?.id ?? null;
  plan.failed.push(...failedOn(failures));
  recordStep(w, plan, 'drain', slurm, sent.took, left, failures);
}

// The entry of a drain or a start on these nodes, or the revision alone when it has nothing to say.
function recordStep(
  w: World,
  plan: SimPlan,
  step: 'drain' | 'start',
  hosts: string[],
  took: string[],
  left: Map<string, string[]>,
  failures: Failures
): void {
  const action = stepAction(plan, step, took.length, left, failures);
  if (action === null) w.bbui.revision++;
  else record(w, plan, action, hosts, noted(plan, left, failures), PLAN_USER);
}

// The start: maintenance on every node, as bbui, under the pack action's name, so the news counts
// it as a maintenance started; and the plan runs. A start that put no node in maintenance, a Drain
// only one among them, started none: it writes no entry the news would count.
function startStep(w: World, plan: SimPlan): void {
  plan.state = 'running';
  const left = new Map<string, string[]>();
  const failures: Failures = new Map();
  if (plan.kind !== 'drain') {
    // Until the drain has ended, a node that is not drained may only wait for its turn.
    const isRead = (name: string) => host(w, name).slurm !== null && !running(w, plan.drainJob);
    const targets = stepTargets(plan, plan.hosts, nodesOf(w), left, isRead);
    const start = (names: string[]) => maintStart(w, names, signed(plan), PLAN_USER);
    plan.maintained = send(targets, start, failures).took;
    plan.failed.push(...failedOn(failures));
  }
  recordStep(w, plan, 'start', plan.hosts, plan.maintained, left, failures);
}

// The end: Probe now on the nodes still in the plan's maintenance, then the finish, once that job
// and the plan's drain have ended. A node whose probe was refused fails.
function endStep(w: World, plan: SimPlan): void {
  const failures: Failures = new Map();
  const probed = plan.maintained.filter((name) =>
    inPlanMaintenance(planNode(w, host(w, name)), plan)
  );
  plan.probeJob = send(probed, (names) => probe(w, names, PLAN_USER), failures).job?.id ?? null;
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
// they ended, so a node still being drained is brought back too.
function returnWhenIdle(w: World, plan: SimPlan, failures: Failures): void {
  plan.returning = true;
  if (busyPlan(w, plan)) w.bbui.revision++;
  else runReturn(w, plan, failures);
}

function runReturn(w: World, plan: SimPlan, failures: Failures): void {
  plan.returning = false;
  if (plan.state !== 'cancelled') {
    finish(w, plan, failures);
    return;
  }
  plan.held = inPlanOrder(plan, bringBack(w, plan, failures));
  // Its own entry has said that it was cancelled: only the nodes that stay out are news.
  if (plan.held.length === 0) return;
  record(w, plan, 'held', plan.held, lastText(plan, failures), PLAN_USER);
}

/**
 * The return, on what the plan took out itself and only while it is still as the plan left it: End
 * maintenance on the nodes still in its maintenance whose checks all pass with no latched error,
 * then Resume on the nodes it still holds drained, once out of maintenance.
 * A node a person brought back, drained again or put in maintenance since is theirs: it counts as
 * back. A node it drained that Supervision drained again since, out of maintenance, failed: it has
 * not come back. Both entries carry the drain time, when the nodes went out. Gives the nodes that
 * did not come back, and files under `failures` why, for those that no call failed on.
 */
function bringBack(w: World, plan: SimPlan, failures: Failures): string[] {
  const text = signed(plan);
  const outSince = plan.drainAt;
  const nodeOf = nodesOf(w);
  const { inMaintenance, passing } = toEndMaintenance(plan, nodeOf);
  const stop = (names: string[]) => maintStop(w, names, text, PLAN_USER);
  const stopped = new Set(send(passing, stop, failures).took);
  if (stopped.size > 0) {
    record(w, plan, END_MAINTENANCE, [...stopped], text, PLAN_USER, { outSince });
  }
  const back = toResume(plan, nodeOf);
  const resumed = sendToSlurm(w, back, (names) => resume(w, names, PLAN_USER), failures).took;
  if (resumed.length > 0) record(w, plan, RESUME, resumed, text, PLAN_USER, { outSince });
  const failed = new Set(failedOn(failures));
  const stay = [...inMaintenance.filter((name) => !stopped.has(name)), ...outAgain(plan, nodeOf)];
  for (const name of stay) {
    if (!failed.has(name)) fileUnder(failures, whyOut(nodeOf(name), plan), [name]);
  }
  return [...stay, ...failed];
}

// The text of the last entry: the reasons in the order of their first nodes in the plan.
function lastText(plan: SimPlan, failures: Failures): string {
  const place = new Map(plan.hosts.map((name, i) => [name, i]));
  const first = (names: string[]) => Math.min(...names.map((name) => place.get(name)!));
  const sorted = [...failures].sort(([, a], [, b]) => first(a) - first(b));
  return noted(plan, new Map(), new Map(sorted));
}

// The finish of its end: the return, then the plan ends, or is held with the nodes that did not
// come back and those a step failed on.
function finish(w: World, plan: SimPlan, failures: Failures): void {
  const { state, held } = finishOf(plan, bringBack(w, plan, failures));
  plan.held = held;
  plan.state = state;
  const hosts = plan.state === 'held' ? plan.held : plan.hosts;
  record(w, plan, plan.state, hosts, lastText(plan, failures), PLAN_USER);
}

// Whether the drain or the start that is due waits for another plan to give back a node they share.
// A plan is over here before its resume has ended, and Slurm's pack refuses a node in a running job.
function waits(w: World, plan: SimPlan): boolean {
  if (waitsForNodes(plan, w.bbui.plans, w.now)) return true;
  const hosts = new Set(plan.hosts);
  return w.actions.some(
    ({ state, action, by, hosts: names }) =>
      state === 'running' &&
      action === 'resume' &&
      by === PLAN_USER &&
      names.some((name) => hosts.has(name))
  );
}

/**
 * Puts the plan's steps still to come on world timers. A step runs only if `dueStep` says it is the
 * one due, and in the same epoch, so a cancelled or moved plan's timers do nothing. Timers due at
 * the same time run in call order: the drain goes before the start. A drain or a start that waits for
 * another plan is left to `planWorker`.
 */
function schedulePlan(w: World, plan: SimPlan): void {
  const { epoch } = plan;
  const at = (due: number, step: PlanStep, run: (w: World, plan: SimPlan) => void) =>
    after(w, due - w.now, (world) => {
      if (plan.epoch !== epoch || dueStep(plan, world.now) !== step) return;
      if (step === 'end' || !waits(world, plan)) run(world, plan);
    });
  if (!plan.drainRan) at(plan.drainAt, 'drain', drainStep);
  if (plan.state === 'scheduled') at(plan.startsAt, 'start', startStep);
  at(plan.endsAt, 'end', endStep);
}

function planOf(w: World, id: string): SimPlan {
  return needPlan(
    w.bbui.plans.find((p) => p.id === id),
    id
  );
}

/**
 * Plans a maintenance by `user`, its author, and puts its steps on world timers. A drain time in
 * the past is kept as now: it drains at once. Writes `created` by the author at `at`. Throws, and
 * changes nothing, for no node or an unknown one, no user, times, a name or a reason the checks
 * refuse, a Drain only plan with no Slurm node, or a node another plan holds in that window.
 */
export function createPlan(w: World, input: PlanInput, user: string, at = w.now): SimPlan {
  const id = `${PLAN_PREFIX}${w.bbui.nextId}`;
  const hosts = checkPlan(input, id, user, w.now, known(w));
  const isSlurm = (name: string) => host(w, name).slurm !== null;
  const conflict = planConflictError(w.bbui.plans, { ...input, hosts }, isSlurm, w.now);
  if (conflict !== null) throw conflict;

  w.bbui.nextId++;
  const plan: SimPlan = {
    ...newPlan(input, id, hosts, user, w.now),
    createdAt: at,
    epoch: 0,
    drainJob: null,
    probeJob: null,
  };
  w.bbui.plans.push(plan);
  record(w, plan, 'created', hosts, plan.reason, user, { at });
  schedulePlan(w, plan);
  return plan;
}

// End now, by a person or the Director: a running plan whose end has not run yet.
function endable(plan: SimPlan): void {
  const refused = endRefusal(plan);
  if (refused !== null) throw new StoreError('conflict', refused);
}

/**
 * Cancels a plan that has not started: `cancelled` by the user, with the reason they typed. Its
 * timers do nothing from now on, and a plan that drained already resumes the nodes it drained, once
 * its drain has ended. Throws, and changes nothing, for an unknown plan, no user or reason, or a plan
 * that is neither scheduled nor waiting.
 */
export function cancelPlan(w: World, id: string, reason: string, user: string): void {
  const plan = planOf(w, id);
  checkPlanChange(reason, user);
  const refused = cancelRefusal(plan);
  if (refused !== null) throw new StoreError('conflict', refused);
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
  checkPlanChange(reason, user);
  endable(plan);
  Object.assign(plan, endedNow(plan, w.now));
  plan.epoch++;
  record(w, plan, 'end now', plan.hosts, reason.trim(), user);
  endStep(w, plan);
}

/**
 * The Director's plan that BBUI missed: the drain and the start of a scheduled plan move to
 * `startsAt`, and its end to `endsAt`. A world-only effect: no entry, the revision moves.
 */
export function movePlan(w: World, id: string, startsAt: number, endsAt: number): void {
  const plan = planOf(w, id);
  if (plan.state !== 'scheduled') {
    throw new Error(`Plan ${id} is ${plan.state}: only a scheduled plan can move.`);
  }
  Object.assign(plan, { drainAt: startsAt, startsAt, endsAt });
  plan.epoch++;
  w.bbui.revision++;
}

/**
 * What the store's worker does with a plan whose drain or start it missed, as after `outage`, a time
 * without it: the plan waits for a person, and its entry says why. The world's own timers miss
 * nothing.
 */
export function missPlan(w: World, id: string, outage?: { from: number; to: number }): void {
  const plan = planOf(w, id);
  if (plan.state !== 'scheduled') {
    throw new Error(`Plan ${id} is ${plan.state}: only a scheduled plan can be missed.`);
  }
  plan.state = 'waiting';
  plan.epoch++;
  const dueAt = plan.drainRan ? plan.startsAt : plan.drainAt;
  const text = notStartedText(plan, dueAt, outage === undefined ? [] : [downFromTo(outage)]);
  record(w, plan, 'not started', plan.hosts, text, PLAN_USER);
}

// Gives up a plan whose end has passed before its start: what it had drained comes back.
function expirePlan(w: World, plan: SimPlan): void {
  plan.state = 'cancelled';
  plan.cancelledAt = w.now;
  plan.epoch++;
  record(w, plan, 'cancelled', plan.hosts, NOT_STARTED, PLAN_USER);
  if (plan.drained.length > 0) returnWhenIdle(w, plan, new Map());
}

/**
 * Start now: `start now` by the user, then what the plan missed, at once: its drain unless it ran,
 * then its start. Its end does not move. Throws, and changes nothing, for an unknown plan, no user,
 * a plan that is not waiting, or one whose end has passed.
 */
export function startPlan(w: World, id: string, user: string): void {
  const plan = planOf(w, id);
  needUser(user, 'A plan change');
  const refused = startRefusal(plan, w.now);
  if (refused !== null) throw new StoreError('conflict', refused);
  Object.assign(plan, startedNow(plan, w.now));
  record(w, plan, 'start now', plan.hosts, '', user);
  moved(w, plan);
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
  Object.assign(plan, startedNow(plan, w.now));
  moved(w, plan);
}

/** The Director's "The plan ends": the end of a running plan moves to now, as `startPlanNow`. */
export function endPlanNow(w: World, id: string): void {
  const plan = planOf(w, id);
  endable(plan);
  Object.assign(plan, endedNow(plan, w.now));
  moved(w, plan);
}

/**
 * The plans' part of the store's worker, a step of the tick just before `bbuiWorker`: the return of
 * a plan that ended or was cancelled runs once its jobs have ended, then the drain and the start that
 * waited for it. A plan that has not started before its end is given up, but for a Drain only plan
 * that has drained: it starts and ends. The timers run first in a tick: any other step due has run.
 * Draws nothing while no plan returns or waits.
 */
export const planWorker: Step = (w) => {
  for (const plan of w.bbui.plans) {
    if (plan.returning && !busyPlan(w, plan)) runReturn(w, plan, new Map());
  }
  for (const plan of w.bbui.plans) {
    // Its other moves do not say that a plan waits for the nodes of another.
    if (nextMove(plan, w.now, null)?.type === 'expire') expirePlan(w, plan);
    if (plan.state !== 'scheduled' || dueStep(plan, w.now) === null || waits(w, plan)) continue;
    if (dueStep(plan, w.now) === 'drain') drainStep(w, plan);
    if (dueStep(plan, w.now) === 'start') startStep(w, plan);
    // A Drain only plan starts however late: the timer of its end may have passed.
    if (dueStep(plan, w.now) === 'end') endStep(w, plan);
  }
};
