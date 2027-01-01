// The steps of a return, as the server that runs them knows them: what becomes of each node, what they
// leave in the row, and their entries. What the plan took out, it brings back, and only that.
import { actionName } from '../../src/data/actionNames';
import {
  finishOf,
  outAgain,
  inPlanMaintenance,
  inPlanOrder,
  noted,
  PLAN_USER,
  planEvent,
  signed,
  toResume,
  whyOut,
} from '../../src/store/plans';
import type { HostWork, PlanRow, StepName } from '../db/repository';
import { CHANGED, type Run } from './calls';
import { TICK_MS } from './lease';
import type { Nodes } from './nodes';
import { PROBE_MS } from './probes';
import {
  byReason,
  countFrom,
  end,
  explain,
  fail,
  failBusy,
  isTold,
  loseAll,
  mark,
  putBehind,
  take,
  underOf,
  type TakeOut,
  type Under,
} from './under';
import { entryText } from './words';

/** The steps of a return, in their order. */
export type Back = Exclude<StepName, TakeOut>;

/**
 * A probe that has ended: its own pass proves it, or one that started at `from` or later, on the
 * clock of the pack. `endedAt` is on BBUI's, ms.
 */
export type Proof = { job: string; from: number; endedAt: number };

export type BackUnder = Under & {
  /** When this server asked for the probe of each host, ms. */
  asked: Map<string, number>;
  /** When the last pass before that probe started, on the clock of the pack, ms; 0 for none. */
  before: Map<string, number>;
  /** By host, the probe that has ended, whose pass is to be read. */
  proofs: Map<string, Proof>;
  /** When the pass of each host that may come back ended, on BBUI's clock, ms. */
  passed: Map<string, number>;
  /** The witnesses whose last probe had no answer: the others are asked for first. */
  muteWitnesses: Set<string>;
};

export type BackRun = Run<Back, BackUnder>;
/** A return between two steps. */
export type Idle = Omit<BackRun, 'name' | 'at'> & { name: null };

const CHECKS_FAIL = 'its checks do not pass';
const ENDED = 'its maintenance has ended';
/**
 * Why a return leaves a node that nothing failed on: the store keeps it as a note, beside those of the
 * nodes that failed.
 */
const MARKS: ReadonlySet<string> = new Set([CHECKS_FAIL, CHANGED, ENDED]);

const NO_RESULT = 'its probe ended with no result';
const UNKNOWN = 'Supervision does not have the node any more';
const MUTE = 'Supervision did not answer for the node';

// ─── The state of a step ─────────────────────────────────────────────────────────

/** The next step, on these hosts. What the return knows of the others goes with it. */
export const nextUnder = (
  hosts: readonly string[],
  { failed, marks, passed }: Pick<BackUnder, 'failed' | 'marks' | 'passed'>
): BackUnder => ({
  ...underOf(hosts, 'not asked yet'),
  failed,
  marks,
  asked: new Map(),
  before: new Map(),
  proofs: new Map(),
  passed,
  muteWitnesses: new Set(),
});

/** The return as its row has it, picked up at `at`: between two steps, or in one that is open. */
export function backOf(
  { drained, maintained, failed, step, work }: PlanRow,
  at: number
): BackUnder {
  const notes = [...work].flatMap(([host, { note }]) =>
    note === null ? [] : [[host, note] as const]
  );
  const said = {
    failed: new Map(notes.filter(([, note]) => !MARKS.has(note))),
    marks: new Map(notes.filter(([, note]) => MARKS.has(note))),
    passed: new Map(),
  };
  if (step === null) return nextUnder([], said);
  // The opening of the step gave a note to each node that it leaves.
  const out = new Set([...(step.name === 'resume' ? [] : failed), ...notes.map(([host]) => host)]);
  const hosts = step.name === 'resume' ? drained : maintained;
  const under = nextUnder(
    hosts.filter((host) => !out.has(host)),
    said
  );
  for (const host of [...under.open.keys()]) {
    const job = work.get(host)?.job ?? null;
    if (job === null) continue;
    under.open.delete(host);
    under.jobs.set(host, job);
  }
  // A probe that was asked for and is not in the row is asked for again.
  if (step.name !== 'probe') loseAll(under, at);
  return under;
}

/** Whether each host of the step has its outcome. */
export const isOver = ({ open, jobs }: Under) => open.size === 0 && jobs.size === 0;

/** Counts from `at` what this server knows to be later than that: the clock was set back since. */
export function countBackFrom(step: BackUnder, at: number): void {
  countFrom(step, at);
  for (const times of [step.asked, step.passed]) {
    for (const [host, time] of times) if (time > at) times.set(host, at);
  }
}

/** The nodes that the plan put in maintenance, and that the return has not decided on. */
export const undecided = ({ maintained, failed }: PlanRow, step: Under): string[] => {
  const out = new Set([...failed, ...step.failed.keys(), ...step.marks.keys()]);
  return maintained.filter((host) => !out.has(host));
};

/** Writes down whose maintenance the step has ended: a later step does not take them up. */
export function markEnded({ took, marks }: Under): void {
  for (const host of took) marks.set(host, ENDED);
}

// ─── What becomes of a host ──────────────────────────────────────────────────────

/**
 * Opens again, in a step of probes, the host that has waited the longest for the others: its call
 * tells whether Supervision takes any. Its pass gets too old meanwhile, and is to be made again.
 */
export function reopenOne(step: BackUnder): void {
  const [host] = step.took;
  if (host === undefined) return;
  step.took.delete(host);
  step.proofs.delete(host);
  step.open.set(host, 'probed again');
}

/**
 * A node of the plan that only waits for its resume: the return has ended its maintenance, or the plan
 * never put it in one. A probe of it tells whether Supervision takes calls, and changes nothing for it,
 * even in the maintenance of somebody else. Undefined when the plan has none.
 */
export function witnessOf({ plan, step }: BackRun): string | undefined {
  const { marks, muteWitnesses } = step;
  const maintained = new Set(plan.maintained);
  const isWitness = (host: string) => {
    const why = marks.get(host);
    return why === undefined ? !maintained.has(host) : why === ENDED;
  };
  const witnesses = plan.drained.filter(isWitness);
  const next = witnesses.find((host) => !muteWitnesses.has(host));
  if (next !== undefined) return next;
  // Each has had its turn.
  muteWitnesses.clear();
  return witnesses[0];
}

/** Fails those of `hosts` that have had no answer for too long. */
export function failMute(step: Under, hosts: Iterable<string>): void {
  for (const host of hosts) {
    step.jobs.delete(host);
    fail(step, host, MUTE);
  }
}

/**
 * Those of these open hosts that can be decided on: the others are read at the next tick. One that
 * the plan put in maintenance, and that Supervision does not have any more, has failed: nobody can say
 * that it is fit to come back.
 */
export function readable({ plan, step }: BackRun, nodes: Nodes, hosts: string[]): string[] {
  const maintained = new Set(plan.maintained);
  return hosts.filter((host) => {
    const why = nodes.unanswered.get(host);
    if (nodes.unread.has(host)) return false;
    if (why !== undefined) {
      explain(step, [host], why);
      putBehind(step, host);
    } else if (!maintained.has(host) || nodes.isSupervised(host)) return true;
    else fail(step, host, UNKNOWN);
    return false;
  });
}

/** Judges the probes that have ended among these hosts, and gives those to probe. */
export function settleProbes({ plan, step }: BackRun, nodes: Nodes, hosts: string[]): string[] {
  const { nodeOf, passOf } = nodes;
  return hosts.filter((host) => {
    if (!inPlanMaintenance(nodeOf(host), plan)) {
      mark(step, host, CHANGED);
      return false;
    }
    const proof = step.proofs.get(host);
    if (proof === undefined) return true;
    const pass = passOf(host);
    const isProven = pass !== null && (pass.job === proof.job || pass.startedAt >= proof.from);
    if (!isProven) fail(step, host, NO_RESULT);
    else if (!nodeOf(host).passes) mark(step, host, CHECKS_FAIL);
    else {
      step.passed.set(host, proof.endedAt);
      take(step, host);
    }
    return false;
  });
}

/** Decides on these hosts of the end of the maintenance, and gives those to call for. */
export function settleStops(
  { plan, step }: BackRun,
  nodes: Nodes,
  hosts: string[],
  now: number
): string[] {
  const { nodeOf, readAt } = nodes;
  return hosts.filter((host) => {
    if (!inPlanMaintenance(nodeOf(host), plan)) {
      // In the maintenance of somebody else, nothing says who ended the plan's.
      if (step.lost.has(host) && nodeOf(host).maintenance === null) take(step, host);
      else mark(step, host, CHANGED);
    } else if (!nodeOf(host).passes) mark(step, host, CHECKS_FAIL);
    else if (isTold(step, host, readAt)) {
      // Only the server that saw the pass knows how old it is: the clock of the pack is another one.
      const passedAt = step.passed.get(host) ?? 0;
      // With no outcome here, the node is probed again.
      if (now - passedAt > PROBE_MS) end(step, host);
      else {
        step.lost.delete(host);
        return true;
      }
    }
    return false;
  });
}

/**
 * Decides on these open hosts of the resume, which no job of the plan holds, and gives those to call
 * for.
 */
export function settleResumes({ plan, step }: BackRun, nodes: Nodes, hosts: string[]): string[] {
  const { nodeOf, jobs, readAt } = nodes;
  const isOut = new Set(toResume(plan, nodeOf));
  const targets = hosts.filter((host) => {
    if (!isOut.has(host)) {
      const isBack = nodeOf(host).drain === null && nodeOf(host).maintenance === null;
      if (isBack && step.lost.has(host) && !step.refused.has(host)) take(step, host);
      else mark(step, host, CHANGED);
    } else if (step.refused.has(host)) fail(step, host, step.open.get(host)!);
    else if (isTold(step, host, readAt)) {
      step.lost.delete(host);
      return true;
    }
    return false;
  });
  return failBusy(step, targets, jobs.listed);
}

// ─── What the return leaves ──────────────────────────────────────────────────────

/** The notes of the hosts that the return is done with: a restart finds the others in the packs. */
const notesOf = ({ failed, marks }: Under): Map<string, HostWork> =>
  new Map([...marks, ...failed].map(([host, note]) => [host, { job: null, note }]));

/** The row of the plan with this step closed. `next`: the one that opens, null for none yet. */
export function movedOn(row: PlanRow, step: BackUnder, next: PlanRow['step']): PlanRow {
  return {
    ...row,
    step: next,
    work: notesOf(step),
    failed: inPlanOrder(row, [...row.failed, ...step.failed.keys()]),
    slurmUntil: step.slurmUntil ?? row.slurmUntil,
  };
}

const ACTIONS: Record<Back, string | null> = {
  // It has no entry, as a probe of a person has none.
  probe: null,
  stop: actionName('supervision', 'maintenance stop'),
  resume: actionName('slurm', 'resume'),
};

/** The entry of the step, as the simulator writes it: none when it brought no node back. */
export function backEntry(row: PlanRow, { name, step }: BackRun, at: number) {
  const action = ACTIONS[name];
  if (action === null || step.took.size === 0) return null;
  const hosts = inPlanOrder(row, [...step.took]);
  return {
    ...planEvent(row, hosts, action, signed(row), PLAN_USER, at),
    outSince: row.drainAt,
  };
}

/** The nodes that are not back once the return has run, and why, null when nothing says it. */
export type Out = ReadonlyMap<string, string | null>;

/** The plan's nodes that are not back, from what the packs say once the return has run. */
export const notBack = (plan: PlanRow, { nodeOf }: Pick<Nodes, 'nodeOf'>): Out =>
  new Map(
    [
      ...plan.maintained.filter((host) => inPlanMaintenance(nodeOf(host), plan)),
      ...outAgain(plan, nodeOf),
      ...toResume(plan, nodeOf),
    ].map((host) => [host, whyOut(nodeOf(host), plan)])
  );

/** The row of the plan once its return has run. `out`: its nodes that are not back. */
export function finished(row: PlanRow, step: BackUnder, out: Out): PlanRow {
  const last = { ...movedOn(row, step, null), returning: false, work: new Map<string, HostWork>() };
  // What its drain or its start failed on was never out: a cancelled plan does not hold it.
  return row.state === 'cancelled'
    ? { ...last, held: inPlanOrder(row, [...out.keys(), ...step.failed.keys()]) }
    : { ...last, ...finishOf(last, [...out.keys()]) };
}

/**
 * Whether the end has begun: a pack has taken a call of the return, or said what becomes of a node. The
 * first step opens at `returningAt`, and a probe opens before anything is asked.
 */
export function hasBegun({ step, work, returningAt }: PlanRow): boolean {
  if (step !== null && (step.name !== 'probe' || step.at !== returningAt)) return true;
  return [...work.values()].some(({ job, note }) => job !== null || note !== null);
}

/** Whether the first probes of a return, which knew nothing of any node, have had an answer. */
export const isHeard = ({ jobs, failed, marks }: BackUnder): boolean =>
  jobs.size + failed.size + marks.size > 0;

/** " The end ran 74 minutes late.", or nothing when it ran within a tick of its time. */
function lateness({ returningAt, endsAt }: PlanRow): string {
  const late = returningAt === null ? 0 : returningAt - endsAt;
  if (late <= TICK_MS) return '';
  const [count, unit] =
    late < 60_000 ? [Math.round(late / 1000), 'second'] : [Math.round(late / 60_000), 'minute'];
  return ` The end ran ${count} ${unit}${count === 1 ? '' : 's'} late.`;
}

/**
 * The last entry of the plan, as the simulator writes it. A plan that was cancelled has its entry
 * already: it has another one only for the nodes that stay out.
 */
export function lastEntry(row: PlanRow, step: BackUnder, out: Out, at: number) {
  const whys = new Map([...out].flatMap(([host, why]) => (why === null ? [] : [[host, why]])));
  const failures = byReason(row, new Map([...whys, ...step.failed]));
  const noteOf = (room = 0) => entryText(noted(row, new Map(), failures), room);
  if (row.state === 'cancelled') {
    const { held } = row;
    return held.length === 0 ? null : planEvent(row, held, 'held', noteOf(), PLAN_USER, at);
  }
  const late = lateness(row);
  // With its full stop.
  const said = noteOf(late.length + 1);
  const text = late === '' || /[.…]$/.test(said) ? said + late : `${said}.${late}`;
  const hosts = row.state === 'held' ? row.held : row.hosts;
  return planEvent(row, hosts, row.state, text, PLAN_USER, at);
}
