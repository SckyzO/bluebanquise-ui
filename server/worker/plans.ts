// The steps of the planned maintenances: the drain and the start. A step is written before the packs
// are called, and closed once they have answered. What is due, on which nodes, and what the entries
// say come from src/store/plans.ts.
import { PACK_NAMES } from '../../src/data/actionNames';
import { fold } from '../../src/data/nodeset';
import { CATCH_UP_MS, nextMove, PLAN_USER } from '../../src/store/plans';
import { auditLine } from '../auth/audit';
import { CommitUnknown, Outage } from '../db/database';
import type { PlanRow, Reads, Repository, Writes } from '../db/repository';
import { oneLine } from '../oneLine';
import { createCalls, type Run } from './calls';
import { LeaseLost, type Lease } from './lease';
import { createNodeReader, type NodeReader, type Nodes, type Silent } from './nodes';
import type { PackClient } from './packs';
import type { PlanPack, Presence } from './reads';
import {
  closed,
  countFrom,
  entryOf,
  explain,
  failuresOf,
  mayComeLate,
  opened,
  pickedUp,
  settle,
  workOf,
  type TakeOut,
  type Under,
} from './under';
import type { WorkerStep } from './worker';

/** The longest that the calls of one plan last in a tick, ms: the other plans and the claims wait. */
const CALLS_MS = 60_000;

/** A step under way: when it began, and the lease it is known under. */
type Known = {
  at: number;
  term: number;
  step: Under;
  /** Since when it waits for a pack, and whether the log says so; null while they answer. */
  waiting: { since: number; isLogged: boolean } | null;
};

type Deps = {
  lease: Lease;
  repository: Pick<Repository, 'plans' | 'planState'>;
  packs: PackClient;
  pack(name: PlanPack): Presence;
  /** The time of day, ms. */
  now(): number;
  audit(line: string): void;
  log(line: string): void;
  /** The server stops: what has no answer keeps none. */
  stop: AbortSignal;
};

/** Whether another plan still has a node of `plan` to give back: it returns, or its end is due. */
function heldByOthers(plan: PlanRow, plans: readonly PlanRow[], at: number): boolean {
  const mine = new Set(plan.hosts);
  return plans.some(
    ({ id, returning, endsAt, hosts }) =>
      id !== plan.id && (returning || endsAt <= at) && hosts.some((host) => mine.has(host))
  );
}

/** Whether `name` is due in the plan at `at`, and not too late. */
function isDue(row: PlanRow, name: TakeOut, at: number): boolean {
  const move = nextMove(row, at, row.drainEnded);
  return move?.type === 'run' && move.step === name;
}

export function createPlanStep(deps: Deps): WorkerStep {
  const { lease, repository, packs, pack, now, audit, log, stop } = deps;
  /** The steps under way, by plan. A new server has none: it asks the packs what was done. */
  const steps = new Map<string, Known>();
  /** What each plan failed with, the last time. */
  const failures = new Map<string, string>();

  /**
   * Writes as the leader, and says so in an audit line: `write` gives its message, or null for a
   * write that needs none.
   */
  async function audited(
    { id, hosts }: PlanRow,
    action: string,
    write: (rows: Reads & Writes) => Promise<string | null>
  ): Promise<void> {
    const say = (result: 'ok' | 'failed', message: string) => {
      const line = { user: PLAN_USER, pack: 'bbui', action, job: '' };
      audit(auditLine({ ...line, hosts: fold(hosts), result, message }));
    };
    try {
      const message = await lease.asLeader(write);
      if (message !== null) say('ok', message);
    } catch (error) {
      if (error instanceof CommitUnknown) {
        say('failed', `${id}, not confirmed, it may have been saved`);
      }
      throw error;
    }
  }

  /** The row of the plan, while the step that began at `at` is still open in it. */
  async function rowOf(rows: Reads, id: string, at: number | null): Promise<PlanRow | null> {
    const row = await rows.plan(id);
    return row !== undefined && (row.step?.at ?? null) === at ? row : null;
  }

  async function keep({ plan, step }: Run, hosts: readonly string[]): Promise<void> {
    const work = workOf(step, hosts);
    if (work.size > 0) await lease.asLeader((rows) => rows.setWork(plan.id, work));
  }

  async function isWanted({ plan, name, at }: Run): Promise<boolean> {
    const row = await repository.planState(plan.id);
    // The time is read last: the machine may have slept since the call before.
    return row?.state === 'scheduled' && row.step?.at === at && isDue(plan, name, now());
  }

  const { follow, findJobs, sendDrains, sendStarts } = createCalls({
    packs,
    now,
    keep,
    isWanted,
    stop,
  });

  /** Decides on the open hosts, and gives those to call for. */
  async function decide(run: Run, nodes: Nodes): Promise<string[]> {
    const { plan, name, step } = run;
    const unfound = name === 'drain' ? await findJobs(run, nodes) : new Set<string>();
    return settle(plan, name, step, nodes, unfound);
  }

  const call = (run: Run, targets: string[], nodes: Nodes) =>
    run.name === 'drain' ? sendDrains(run, targets, nodes) : sendStarts(run, targets);

  /** Opens the step when the packs answer, or closes it at once when it has nothing to call. */
  async function open(plan: PlanRow, name: TakeOut, reader: NodeReader): Promise<void> {
    const step = opened(plan);
    const run = { plan, name, at: now(), step, until: now() + CALLS_MS };
    if (reader.missing(plan) !== null) return;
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
    steps.set(plan.id, { at, term: lease.term(), step, waiting: null });
    await call(run, targets, nodes);
    await conclude(run);
  }

  /** Goes on with a step that is open, by this server or by one that stopped. */
  async function goOn(plan: PlanRow, name: TakeOut, at: number, reader: NodeReader): Promise<void> {
    let known = steps.get(plan.id);
    if (known?.at !== at || known.term !== lease.term()) {
      known = { at, term: lease.term(), step: pickedUp(plan, now()), waiting: null };
      steps.set(plan.id, known);
    }
    const { step } = known;
    countFrom(step, now());
    const run = { plan, name, at, step, until: now() + CALLS_MS };
    // Too late, past its end, or cancelled: nothing more is asked of the packs.
    const mayCall = plan.state === 'scheduled' && isDue(plan, name, now());
    let silence = await follow(run);
    if (step.open.size > 0 && (mayCall || step.lost.size > 0)) {
      const slurmUntil = Math.max(plan.slurmUntil ?? 0, step.slurmUntil ?? 0);
      const hosts = [...step.open.keys()];
      const nodes = await reader.read({ plan, step: name, hosts, slurmUntil });
      if ('silent' in nodes) {
        silence = nodes;
        explain(step, hosts, nodes.silent);
      } else {
        const targets = await decide(run, nodes);
        await keep(run, hosts);
        if (mayCall) await call(run, targets, nodes);
      }
    }
    sayWaiting(run, known, silence);
    await conclude(run);
  }

  /** Says once, in the log, that a step waits for a pack, until it answers. */
  function sayWaiting({ plan, name }: Run, known: Known, silence: Silent | null): void {
    if (silence === null) {
      known.waiting = null;
      return;
    }
    known.waiting ??= { since: now(), isLogged: false };
    const { since, isLogged } = known.waiting;
    if (isLogged || stop.aborted || now() - since < CATCH_UP_MS) return;
    known.waiting.isLogged = true;
    const { pack: silent, silent: why } = silence;
    const minutes = CATCH_UP_MS / 60_000;
    log(
      `the ${name} of plan ${plan.id} has waited for ${PACK_NAMES[silent]} for ${minutes} minutes: ${why}`
    );
  }

  /** Closes the step once nothing more can come of it. */
  async function conclude(run: Run): Promise<void> {
    const { plan, step } = run;
    const { open: left, lost, jobs, took } = step;
    // A job that the pack took is followed for as long as it runs.
    if (stop.aborted || jobs.size > 0) return;
    if (left.size > 0 && plan.state === 'scheduled') {
      const move = nextMove(plan, now(), plan.drainEnded);
      // It goes on at the next tick. With no move, the clock was set back to before the step.
      if (move === null || move.type === 'run') return;
      // The packs must say first what became of the calls with no answer. When a node has taken the
      // step, it is enough that none of them can still come: the return looks at them all.
      if (took.size > 0 ? mayComeLate(step, now()) : lost.size > 0) return;
      if (took.size === 0) {
        await giveUp(plan, run.at);
        return;
      }
    } else if (lost.size > 0) return;
    await close(run, run.at);
  }

  /** Writes what the step did, its one entry, and what comes next. */
  async function close(
    { plan, name, step }: Run,
    /** When it was opened, null for one that had nothing to call. */
    at: number | null
  ): Promise<void> {
    const action = name === 'drain' ? 'plan.drain' : 'plan.maintenance';
    await audited(plan, action, async (rows) => {
      const row = await rowOf(rows, plan.id, at);
      if (row === null) return null;
      if (at === null && (row.returning || !isDue(row, name, now()))) return null;
      await rows.savePlan(closed(row, name, step, now()));
      const entry = entryOf(row, name, step, now());
      if (entry !== null) await rows.addEntry(entry);
      await rows.moveRevision();
      const failed = failuresOf(row, step).size;
      return failed === 0 ? row.id : `${row.id}, ${failed} failed`;
    });
    steps.delete(plan.id);
  }

  /**
   * Leaves to a person a plan whose step is too late, and that no node took. One whose end has passed
   * meanwhile only loses its step. `at`: when the step was opened, null when it was not.
   */
  async function giveUp(plan: PlanRow, at: number | null): Promise<void> {
    await audited(plan, 'plan.wait', async (rows) => {
      const row = await rowOf(rows, plan.id, at);
      if (row?.state !== 'scheduled') return null;
      const isLate = nextMove(row, now(), row.drainEnded)?.type === 'wait';
      const state = isLate ? 'waiting' : row.state;
      await rows.savePlan({ ...row, state, step: null, work: new Map() });
      await rows.moveRevision();
      return isLate ? row.id : null;
    });
    steps.delete(plan.id);
  }

  async function advance(
    plan: PlanRow,
    plans: readonly PlanRow[],
    reader: NodeReader
  ): Promise<void> {
    const { step } = plan;
    if (step?.name === 'drain' || step?.name === 'start') {
      await goOn(plan, step.name, step.at, reader);
      return;
    }
    if (step !== null || plan.returning) return;
    const at = now();
    const move = nextMove(plan, at, plan.drainEnded);
    if (move?.type === 'wait') await giveUp(plan, null);
    else if (move?.type === 'run' && move.step !== 'end' && !heldByOthers(plan, plans, at)) {
      await open(plan, move.step, reader);
    }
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
    const reader = createNodeReader({ packs, pack, now });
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
