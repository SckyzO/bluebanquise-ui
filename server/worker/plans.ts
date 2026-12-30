// The planned maintenances: their drain and their start, then their return (return.ts). A step is
// written before the packs are called, and closed once they have answered. What is due, on which
// nodes, and what the entries say come from src/store/plans.ts.
import { waitsForNodes } from '../../src/store/plans';
import { Outage } from '../db/database';
import type { PlanRow, Repository } from '../db/repository';
import { oneLine } from '../oneLine';
import { createCalls, type Run } from './calls';
import { LeaseLost, type Lease } from './lease';
import { createNodeReader, type NodeReader, type Nodes } from './nodes';
import type { PackClient } from './packs';
import type { PlanPack, Presence } from './reads';
import { createReturn } from './return';
import { CALLS_MS, createSteps, isDue, moveOf } from './steps';
import {
  closed,
  countFrom,
  entryOf,
  explain,
  failuresOf,
  isTakeOut,
  lose,
  mayComeLate,
  opened,
  pickedUp,
  settle,
  workOf,
  type TakeOut,
  type Under,
} from './under';
import type { WorkerStep } from './worker';

/** A step under way: when it began, and the lease it is known under. */
type Known = { at: number; term: number; step: Under };

type Deps = {
  lease: Lease;
  repository: Pick<Repository, 'plans' | 'planState' | 'slurmSeen'>;
  packs: PackClient;
  pack(name: PlanPack): Presence;
  /** The time of day, ms. */
  now(): number;
  audit(line: string): void;
  log(line: string): void;
  /** The server stops: what has no answer keeps none. */
  stop: AbortSignal;
};

export function createPlanStep(deps: Deps): WorkerStep {
  const { lease, repository, packs, pack, now, log, stop } = deps;
  const steps = createSteps(deps);
  const { audited, rowOf, keep, isWanted, sayWaiting, forgetWait } = steps;
  /** The steps under way, by plan. A new server has none: it asks the packs what was done. */
  const known = new Map<string, Known>();
  /** What each plan failed with, the last time. */
  const failures = new Map<string, string>();

  const calls = createCalls({ packs, now, keep, isWanted, stop });
  const { follow, findJobs, sendToSlurm, sendMaintenances } = calls;
  const bringBack = createReturn({ lease, steps, calls, packs, now, stop });

  /** Decides on the open hosts, and gives those to call for. */
  async function decide(run: Run<TakeOut>, nodes: Nodes): Promise<string[]> {
    const { plan, name, step } = run;
    const unfound = name === 'drain' ? await findJobs(run, nodes) : new Set<string>();
    return settle(plan, name, step, nodes, unfound);
  }

  const call = (run: Run<TakeOut>, targets: string[], nodes: Nodes) =>
    run.name === 'drain' ? sendToSlurm(run, targets, nodes) : sendMaintenances(run, targets);

  /** Opens the step when the packs answer, or closes it at once when it has nothing to call. */
  async function open(plan: PlanRow, name: TakeOut, reader: NodeReader): Promise<void> {
    const step = opened(plan);
    const run: Run<TakeOut> = { plan, name, at: now(), step, until: now() + CALLS_MS };
    if ((await reader.missing(plan)) !== null) return;
    if (name === 'start' && plan.kind === 'drain') {
      step.open.clear();
      await close(run, null);
      return;
    }
    const { slurmUntil } = plan;
    const nodes = await reader.read({ plan, step: name, hosts: [...step.open.keys()], slurmUntil });
    if ('silent' in nodes) return;
    const targets = await decide(run, nodes);
    if (step.open.size === 0 && step.jobs.size === 0) {
      await close(run, null);
      return;
    }
    const { at } = run;
    const isOpen = await lease.asLeader(async (rows) => {
      // A person may have cancelled it since.
      const row = await rowOf(rows, plan.id, null);
      if (row === null || row.returning || !isDue(row, name, at)) return false;
      const work = workOf(step, plan.hosts);
      await rows.savePlan({ ...row, step: { name, at }, work });
      return true;
    });
    if (!isOpen) return;
    known.set(plan.id, { at, term: lease.term(), step });
    await call(run, targets, nodes);
    await conclude(run);
  }

  /** Goes on with a step that is open, by this server or by one that stopped. */
  async function goOn(plan: PlanRow, name: TakeOut, at: number, reader: NodeReader): Promise<void> {
    const last = known.get(plan.id);
    const isKnown = last?.at === at && last.term === lease.term();
    const step = isKnown ? last.step : pickedUp(plan, now());
    known.set(plan.id, { at, term: lease.term(), step });
    countFrom(step, now());
    const run = { plan, name, at, step, until: now() + CALLS_MS };
    // Too late, past its end, or cancelled: nothing more is asked of the packs.
    const mayCall = plan.state === 'scheduled' && isDue(plan, name, now());
    const gone = name === 'drain' ? await reader.slurmGone(plan) : null;
    if (gone !== null) {
      // Nothing will say what it drained. What it may have is the plan's, and its return says so: read
      // now, each node would be none of Slurm's. One that never was may be among them after a restart:
      // nothing tells it from the others any more, and the return holds it with them.
      for (const host of step.jobs.keys()) lose(step, host, { at: now(), isOver: true }, gone);
      step.jobs.clear();
      for (const host of step.lost.keys()) step.open.set(host, gone);
      await close(run, { name, at });
      return;
    }
    let silence = await follow(run);
    /** The hosts that hold up the step no more: Supervision has not answered for them for long. */
    let late = new Set<string>();
    if (step.open.size > 0 && (mayCall || step.lost.size > 0)) {
      const slurmUntil = Math.max(plan.slurmUntil ?? 0, step.slurmUntil ?? 0);
      const hosts = [...step.open.keys()];
      const nodes = await reader.read({ plan, step: name, hosts, slurmUntil });
      if ('silent' in nodes) {
        silence = nodes;
        explain(step, hosts, nodes.silent);
        // Without Slurm, nothing was asked of Supervision.
        if (nodes.pack === 'supervision') steps.overdue(plan, hosts, true, () => false);
      } else {
        const { unanswered, isDown } = nodes;
        late = steps.overdue(plan, hosts, isDown, (host) => unanswered.has(host));
        const targets = await decide(run, nodes);
        await keep(run, hosts);
        if (mayCall) await call(run, targets, nodes);
        const unsaid = [...unanswered].find(([host]) => step.lost.has(host));
        if (unsaid !== undefined) silence = { pack: 'supervision', silent: unsaid[1] };
      }
    }
    sayWaiting(plan, name, silence);
    await conclude(run, late);
  }

  /**
   * Closes the step once nothing more can come of it. A node of `late` holds it up no more: the plan
   * keeps it as one that it may have taken.
   */
  async function conclude(run: Run<TakeOut>, late: ReadonlySet<string> = new Set()): Promise<void> {
    const { plan, name, at, step } = run;
    const { open: left, lost, jobs, took } = step;
    // A job that the pack took is followed for as long as it runs.
    if (stop.aborted || jobs.size > 0) return;
    const isUntold = [...lost.keys()].some((host) => !late.has(host));
    if (left.size > 0 && plan.state === 'scheduled') {
      const move = moveOf(plan, now());
      // It goes on at the next tick. With no move, the clock was set back to before the step.
      if (move === null || move.type === 'run') return;
      // The packs must say first what became of the calls with no answer. When a node has taken the
      // step, it is enough that none of them can still come: the return looks at them all.
      if (took.size > 0 ? mayComeLate(step, now()) : isUntold) return;
      if (took.size === 0 && lost.size === 0) {
        await giveUp(plan, { name, at });
        return;
      }
    } else if (isUntold) return;
    await close(run, { name, at });
  }

  /** Writes what the step did, its one entry, and what comes next. */
  async function close(
    { plan, name, step }: Run<TakeOut>,
    /** The step in the row, null for one that had nothing to call. */
    from: PlanRow['step']
  ): Promise<void> {
    const action = name === 'drain' ? 'plan.drain' : 'plan.maintenance';
    await audited(plan, action, async (rows) => {
      const row = await rowOf(rows, plan.id, from);
      if (row === null) return null;
      if (from === null && (row.returning || !isDue(row, name, now()))) return null;
      await rows.savePlan(closed(row, name, step, now()));
      const entry = entryOf(row, name, step, now());
      if (entry !== null) await rows.addEntry(entry);
      await rows.moveRevision();
      const failed = failuresOf(row, step).size;
      return failed === 0 ? row.id : `${row.id}, ${failed} failed`;
    });
    known.delete(plan.id);
    forgetWait(plan);
  }

  /**
   * Leaves to a person a plan whose step is too late, and that no node took. One whose end has passed
   * meanwhile only loses its step. `from`: the step in the row, null for none.
   */
  async function giveUp(plan: PlanRow, from: PlanRow['step']): Promise<void> {
    await audited(plan, 'plan.wait', async (rows) => {
      const row = await rowOf(rows, plan.id, from);
      if (row?.state !== 'scheduled') return null;
      const isLate = moveOf(row, now())?.type === 'wait';
      const state = isLate ? 'waiting' : row.state;
      await rows.savePlan({ ...row, state, step: null, work: new Map() });
      await rows.moveRevision();
      return isLate ? row.id : null;
    });
    known.delete(plan.id);
    forgetWait(plan);
  }

  async function advance(
    plan: PlanRow,
    plans: readonly PlanRow[],
    reader: NodeReader
  ): Promise<void> {
    const { step } = plan;
    if (step !== null && isTakeOut(step.name)) {
      const { name, at } = step;
      await steps.look(plan, () => goOn(plan, name, at, reader));
      return;
    }
    const at = now();
    if (plan.returning || isDue(plan, 'end', at)) {
      await bringBack(plan, reader);
      return;
    }
    const move = moveOf(plan, at);
    if (move === null || move.type === 'expire' || move.step === 'end') return;
    // It misses nothing meanwhile: it is late from when they are free.
    if (waitsForNodes(plan, plans, at)) return;
    if (move.type === 'wait') await giveUp(plan, null);
    else await open(plan, move.step, reader);
  }

  /** A plan that fails has its line, until it works again, and does not hold up the others. */
  function sayFailure({ id }: PlanRow, error: unknown): void {
    // The repository has logged an outage.
    const line = error instanceof Outage ? '' : oneLine(error);
    if (line !== '' && failures.get(id) !== line && !stop.aborted) {
      log(`the worker failed on plan ${id}: ${line}`);
    }
    failures.set(id, line);
  }

  return async () => {
    const plans = await repository.plans('live');
    const reader = createNodeReader({ packs, pack, slurmSeen: () => repository.slurmSeen(), now });
    for (const plan of plans) {
      if (stop.aborted) return;
      try {
        await advance(plan, plans, reader);
        failures.delete(plan.id);
      } catch (error) {
        if (error instanceof LeaseLost) throw error;
        sayFailure(plan, error);
      }
    }
  };
}
