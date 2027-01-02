// A step of a plan under way, as the server that runs it knows it, and what the store keeps of it.
import {
  drainedByPlan,
  fileUnder,
  inPlanMaintenance,
  inPlanOrder,
  noted,
  PLAN_USER,
  planEvent,
  signed,
  stepAction,
  stepTargets,
  type Failures,
  type StorePlan,
} from '../../src/store/plans';
import type { HostWork, PlanRow, StepName } from '../db/repository';
import type { Jobs, Nodes, SlurmJob } from './nodes';
import { entryText } from './words';

const BUSY = 'already in a running job';
/**
 * How long after a call with no answer the pack may still do it, ms. BBUI waits 30 s for an answer,
 * and the pack may only have the call in a queue by then.
 */
const LATE_CALL_MS = 2 * 60_000;
/** The most reasons that an entry gives for the nodes that failed. */
const MAX_REASONS = 5;
const OTHER_REASONS = "other errors, in the pack's log";

/** The steps that take nodes out. The others are the return's (back.ts). */
export type TakeOut = 'drain' | 'start';
export const isTakeOut = (name: StepName): name is TakeOut => name === 'drain' || name === 'start';

/**
 * A call for a host that nobody knows the outcome of. `at`: when BBUI gave it up, ms. `isOver`: the
 * pack does nothing more of it, and says what was done to who asks.
 */
type Lost = { at: number; isOver: boolean };

/**
 * A step under way, as this server knows it. Each host of the plan is in one of `open`, `jobs`,
 * `took`, `failed` and `marks`, or the step has nothing to do with it.
 */
export type Under = {
  /** Those with no outcome yet, and why. */
  open: Map<string, string>;
  /**
   * Those of `open` that may be done already: their last call had no answer, or the server that
   * opened the step has stopped, and may have called for them or not.
   */
  lost: Map<string, Lost>;
  /** By host, the job of Slurm's pack under way. */
  jobs: Map<string, string>;
  took: Set<string>;
  failed: Map<string, string>;
  /** Those that others hold, under why. */
  left: Map<string, string[]>;
  /** Those the step does not concern: not Slurm nodes, for a drain. */
  aside: Set<string>;
  /** Those that a return leaves as they are, and why: it goes in the row, and in no entry. */
  marks: Map<string, string>;
  /** Those of `open` that a resume failed on: they have failed, unless someone else has them back. */
  refused: Set<string>;
  /** When the last job that ended did, on the clock of the pack, ms. */
  slurmUntil: number | null;
  /** When Slurm was read, for the set that its pack has just refused as a whole, ms. */
  refusedOn: number | null;
};

/** A step with no outcome for these hosts yet, and why. */
export const underOf = (hosts: readonly string[], why: string): Under => ({
  open: new Map(hosts.map((host) => [host, why])),
  lost: new Map(),
  jobs: new Map(),
  took: new Set(),
  failed: new Map(),
  left: new Map(),
  aside: new Set(),
  marks: new Map(),
  refused: new Set(),
  slurmUntil: null,
  refusedOn: null,
});

function under({ hosts, failed, work }: PlanRow, why: string): Under {
  // A node that an earlier step failed on goes no further.
  const out = new Set(failed);
  return underOf(
    hosts.filter((host) => !work.has(host) && !out.has(host)),
    why
  );
}

/** The outcome of each open host is not known: the server that opened the step has stopped. */
export function loseAll(step: Under, at: number): void {
  for (const host of step.open.keys()) step.lost.set(host, { at, isOver: false });
}

/** Why a host is open that nothing was said of yet: in a new step, and in one that was picked up. */
const NOT_ASKED = 'not asked in time';
const WAS_DOWN = 'BBUI was down';

/** A step that this server opens: nobody has been called. */
export const opened = (plan: PlanRow): Under => under(plan, NOT_ASKED);

/** The step that another server left open, from its row, picked up at `at`. */
export function pickedUp(plan: PlanRow, at: number): Under {
  const step = under(plan, WAS_DOWN);
  for (const [host, { job, note }] of plan.work) {
    if (note !== null) step.failed.set(host, note);
    else if (job !== null) step.jobs.set(host, job);
  }
  loseAll(step, at);
  return step;
}

/**
 * What the store keeps of these hosts, for the server that takes over: the job that does them, or why
 * they failed or were left. The packs say the rest.
 */
export function workOf(
  { jobs, failed, marks, lost }: Under,
  hosts: readonly string[]
): Map<string, HostWork> {
  const work = new Map<string, HostWork>();
  for (const host of hosts) {
    const job = jobs.get(host) ?? null;
    const note = failed.get(host) ?? marks.get(host) ?? null;
    // The job that the store has for the host is over.
    if (job !== null || note !== null || lost.get(host)?.isOver) work.set(host, { job, note });
  }
  return work;
}

// ─── What becomes of a host ──────────────────────────────────────────────────────

/** Takes the host out of those with no outcome. */
export function end({ open, lost }: Under, host: string): void {
  open.delete(host);
  lost.delete(host);
}

export function take(step: Under, host: string): void {
  step.took.add(host);
  end(step, host);
}

export function fail(step: Under, host: string, why: string): void {
  step.failed.set(host, why);
  end(step, host);
}

/** The return leaves the host as it is. */
export function mark(step: Under, host: string, why: string): void {
  step.marks.set(host, why);
  end(step, host);
}

/** The job does the host: what it says of it is the outcome. */
export function followJob(step: Under, host: string, job: string): void {
  step.jobs.set(host, job);
  end(step, host);
}

/** The outcome of the host is not known, and why. */
export function lose(step: Under, host: string, lost: Lost, why: string): void {
  step.open.set(host, why);
  step.lost.set(host, lost);
}

/** Why these hosts are still open, for those that no call has reached. */
export function explain({ open, lost }: Under, hosts: Iterable<string>, why: string): void {
  for (const host of hosts) if (open.has(host) && !lost.has(host)) open.set(host, why);
}

/** Puts an open host behind the others: those that have no answer would keep the rest from their turn. */
export function putBehind({ open }: Under, host: string): void {
  const why = open.get(host);
  if (why === undefined) return;
  open.delete(host);
  open.set(host, why);
}

/**
 * By host, what a pack last said of those that a step has not taken, or why it said nothing. `silent`:
 * the last silence that the step has met, for those that nothing else was said of.
 */
export function holdsOf({ failed, open }: Under, silent: string | undefined): Map<string, string> {
  const holds = new Map(failed);
  for (const [host, why] of open) {
    const last = why === NOT_ASKED || why === WAS_DOWN ? silent : why;
    if (last !== undefined) holds.set(host, last);
  }
  return holds;
}

/** Counts from `at` a call given up later than that: the clock was set back since. */
export function countFrom({ lost }: Under, at: number): void {
  for (const [host, call] of lost) if (call.at > at) lost.set(host, { ...call, at });
}

/** Whether the pack may still do a call of the step after `at`. */
export const mayComeLate = ({ lost }: Under, at: number): boolean =>
  [...lost.values()].some((call) => at < call.at + LATE_CALL_MS);

/** Whether what was read at `at` tells what became of the last call for the host. */
export function isTold({ lost }: Under, host: string, at: number): boolean {
  const call = lost.get(host);
  return call === undefined || call.isOver || at >= call.at + LATE_CALL_MS;
}

/** Whether the job is the plan's own drain: nobody else signs as it does. */
const isDrainOf =
  (plan: StorePlan) =>
  ({ action, by, reason }: SlurmJob) =>
    action === 'drain' && by === PLAN_USER && reason === signed(plan);

/**
 * Whether the job is the plan's own resume, of a step opened at `at`. It has no reason: nobody else
 * resumes a node of the plan as bbui once the plan has drained it, but the plan before may have done it
 * a moment earlier. The end of the drain is on the clock of the pack, as the job is, which gives whole
 * seconds.
 */
const isResumeOf =
  ({ slurmUntil }: PlanRow, at: number) =>
  ({ action, by, state, started }: SlurmJob) =>
    action === 'resume' &&
    by === PLAN_USER &&
    (state === 'running' || started >= Math.floor((slurmUntil ?? at) / 1000));

/** The drains of the plan that still run. */
export const runningDrains = (plan: StorePlan, listed: Jobs['listed']): Jobs['listed'] =>
  listed.filter((job) => job.state === 'running' && isDrainOf(plan)(job));

/**
 * Follows the jobs of the step among these: those that run, and those that ended with a word on a node
 * whose call had no answer. One that was followed to its end has said what it had to.
 */
export function adoptJobs(
  { plan, name, at, step }: { plan: PlanRow; name: StepName; at: number; step: Under },
  listed: Jobs['listed']
): void {
  const own = listed.filter(name === 'resume' ? isResumeOf(plan, at) : isDrainOf(plan));
  if (own.length === 0) return;
  for (const host of [...step.open.keys()]) {
    const isUnheard = step.lost.get(host)?.isOver === false;
    const job = own.find(({ state, results, nodes }) =>
      state === 'running' ? nodes?.has(host) : isUnheard && results?.[host] !== undefined
    );
    if (job !== undefined) followJob(step, host, job.job);
  }
}

/** Fails the nodes of `hosts` that a running job holds, and gives the others. */
export function failBusy(step: Under, hosts: string[], listed: Jobs['listed']): string[] {
  const running = listed.filter(({ state }) => state === 'running');
  return hosts.filter((host) => {
    const isBusy = running.some(({ nodes }) => nodes?.has(host));
    if (isBusy) fail(step, host, BUSY);
    return !isBusy;
  });
}

/**
 * Decides on these open hosts from what the packs say, and gives those to call for. A start waits for
 * the job that resumes a node. `unfound`: those whose job could not be looked for.
 */
export function settle(
  { plan, name, step }: { plan: PlanRow; name: TakeOut; step: Under },
  nodes: Nodes,
  hosts: readonly string[],
  unfound: ReadonlySet<string>
): string[] {
  const { nodeOf, isSlurm, unanswered, jobs, readAt } = nodes;
  const isDone = name === 'drain' ? drainedByPlan : inPlanMaintenance;
  // Slurm's pack lists a node that the plan drained as it was, until the end of the job that resumes it.
  const drained = new Set(name === 'start' ? plan.drained : []);
  const resumes = jobs.listed.filter((job) => job.state === 'running' && job.action === 'resume');
  const isResumed = (host: string) =>
    drained.has(host) && resumes.some(({ nodes: names }) => names?.has(host));
  const rest: string[] = [];
  for (const host of hosts) {
    const why = unanswered.get(host);
    if (name === 'drain' && !isSlurm(host)) {
      step.aside.add(host);
      end(step, host);
    } else if (why !== undefined) explain(step, [host], why);
    else if (isDone(nodeOf(host), plan)) take(step, host);
    else if (isResumed(host)) explain(step, [host], BUSY);
    else if (isTold(step, host, readAt) && !unfound.has(host)) {
      step.lost.delete(host);
      rest.push(host);
    }
  }
  const targets = stepTargets(plan, rest, nodeOf, step.left, isSlurm);
  const isTarget = new Set(targets);
  for (const host of rest) if (!isTarget.has(host)) end(step, host);
  return name === 'drain' ? failBusy(step, targets, jobs.listed) : targets;
}

// ─── What the step leaves ────────────────────────────────────────────────────────

/** Why each host failed. Of a plan that was cancelled, those with no outcome have not. */
export function failuresOf({ state }: PlanRow, { open, failed }: Under): Map<string, string> {
  return new Map(state === 'cancelled' ? failed : [...failed, ...open]);
}

/** The row of the plan once the step is closed, at `at`. */
export function closed(row: PlanRow, name: TakeOut, step: Under, at: number): PlanRow {
  // A call with no answer may have worked. The return then finds the node: it brings back only what
  // is still as the plan left it.
  const taken = inPlanOrder(row, [...step.took, ...step.lost.keys()]);
  const failed = inPlanOrder(row, [...row.failed, ...failuresOf(row, step).keys()]);
  const next = { ...row, step: null, work: new Map<string, HostWork>(), failed };
  if (name === 'start') {
    const state = row.state === 'scheduled' ? 'running' : row.state;
    return { ...next, state, maintained: taken };
  }
  const slurmUntil = step.slurmUntil ?? row.slurmUntil;
  return { ...next, drainRan: true, drainEnded: at, slurmUntil, drained: taken };
}

/** The nodes by what they failed with, or by what held them, as an entry gives them. */
export function byReason({ hosts }: PlanRow, byHost: ReadonlyMap<string, string>): Failures {
  const failures: Failures = new Map();
  for (const host of hosts) {
    const why = byHost.get(host);
    if (why === undefined) continue;
    const isGiven = failures.has(why) || failures.size < MAX_REASONS;
    fileUnder(failures, isGiven ? why : OTHER_REASONS, [host]);
  }
  return failures;
}

/** The entry of the step, as the simulator writes it: none when it has nothing to say. */
export function entryOf(row: PlanRow, name: TakeOut, step: Under, at: number) {
  const byHost = failuresOf(row, step);
  const failures = byReason(row, byHost);
  const notAsked = (host: string) => step.open.has(host) && !byHost.has(host);
  const hosts = row.hosts.filter((host) => !step.aside.has(host) && !notAsked(host));
  const action = stepAction(row, name, step.took.size, step.left, failures);
  if (action === null || hosts.length === 0) return null;
  const text = entryText(noted(row, step.left, failures));
  return planEvent(row, hosts, action, text, PLAN_USER, at);
}
