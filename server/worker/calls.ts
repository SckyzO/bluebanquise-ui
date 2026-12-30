// What a step of a plan asks of the packs: how its jobs end, then the drains and the resumes, and the
// maintenances to start and to end.
import { fold } from '../../src/data/nodeset';
import type { PackJob } from '../../src/data/wire';
import { drainedByPlan, inPlanMaintenance, signed } from '../../src/store/plans';
import type { PlanRow, StepName } from '../db/repository';
import { AT_ONCE, groupsOf, readJobsToAct, type Jobs, type Nodes } from './nodes';
import { isOwnSilence, type PackClient } from './packs';
import type { PlanPack } from './reads';
import { silentOf, type Silent } from './silent';
import { hostPath, maintenanceOf, readHost } from './supervision';
import {
  adoptJobs,
  explain,
  fail,
  failBusy,
  followJob,
  isTold,
  lose,
  mark,
  runningDrains,
  take,
  type Under,
} from './under';

/** The longest node set that Slurm's pack takes, in characters. */
const MAX_SET = 1000;
/** The refusals of a whole call of Slurm after which the step goes on at the next tick. */
const MAX_REFUSALS = 3;
/** How much older than the step its first job may look, ms: the clock of the pack is another one. */
const CLOCKS_MS = 5 * 60_000;

/** Why a return leaves a node: it is no longer as the plan left it. */
export const CHANGED = 'someone has changed it since';

/** A step of a plan, for one tick. */
export type Run<Name extends StepName = StepName, Step extends Under = Under> = {
  plan: PlanRow;
  name: Name;
  /** When the step was opened. */
  at: number;
  step: Step;
  /** When the calls stop, to go on at the next tick, ms. */
  until: number;
};

/**
 * Reads the hosts again just before a call, and gives those that it still suits: null when a pack does
 * not say.
 */
export type Recheck = (hosts: string[]) => Promise<string[] | null>;
/** What the step has just read will do. */
const asRead: Recheck = async (hosts) => hosts;

/** Hears of the hosts of a group of calls that had an answer, and of those that had none. */
export type Written = (answered: string[], lost: string[]) => void;

type Deps = {
  packs: PackClient;
  /** The time of day, ms. */
  now(): number;
  /** Writes what became of these hosts, for the server that takes over. */
  keep(run: Run, hosts: readonly string[]): Promise<void>;
  /** Whether the step still wants its calls, now. */
  isWanted(run: Run): Promise<boolean>;
  /** The server stops. */
  stop: AbortSignal;
};

/**
 * What a pack says of a host, or of a set, on one line. An entry names the hosts beside it: those
 * that failed for the same reason then have one line.
 */
function textOf(text: string, host?: string): string {
  const line = text.replace(/\s+/g, ' ').trim();
  if (host === undefined) return line;
  const name = host.replaceAll('.', '\\.');
  return line.replace(new RegExp(`(?<![\\w.-])${name}(?![\\w-]|\\.\\w)`, 'g'), 'the node');
}

/** What a pack says when it refuses. */
export function refusalOf(
  { status, body }: { status: number; body: unknown },
  host?: string
): string {
  const { error } = (body ?? {}) as { error?: unknown };
  return typeof error === 'string' ? textOf(error, host) : `the pack answered ${status}`;
}

/** The names in as few sets as it takes, each short enough for Slurm's pack. */
function setsOf(names: string[]): string[][] {
  if (names.length === 0) return [];
  if (names.length === 1 || fold(names).length <= MAX_SET) return [names];
  const half = Math.ceil(names.length / 2);
  return [...setsOf(names.slice(0, half)), ...setsOf(names.slice(half))];
}

export function createCalls({ packs, now, keep, isWanted, stop }: Deps) {
  const mayGoOn = ({ until }: Run) => !stop.aborted && now() < until;

  /** Asks the jobs under way how they end. Gives the silence of the pack, null when it answers. */
  async function follow(run: Run): Promise<Silent | null> {
    const { step, name } = run;
    let silence: Silent | null = null;
    const cut: string[] = [];
    for (const id of new Set(step.jobs.values())) {
      const answer = await packs.get<PackJob>('slurm', `api/jobs/${encodeURIComponent(id)}`);
      if ('silent' in answer) {
        silence = silentOf('slurm', answer.silent);
        continue;
      }
      const isGone = answer.status === 404;
      if (!isGone && typeof answer.body?.ended !== 'number') continue;
      const { ended, results }: Partial<PackJob> = isGone ? {} : answer.body;
      // A pack that has dropped a job no longer says when it ended.
      const endedAt = typeof ended === 'number' ? ended * 1000 : now();
      step.slurmUntil = Math.max(step.slurmUntil ?? 0, endedAt);
      for (const [host, job] of step.jobs) {
        if (job !== id) continue;
        step.jobs.delete(host);
        const result = results?.[host];
        if (result?.ok === true) take(step, host);
        else if (result !== undefined && name !== 'resume') {
          fail(step, host, textOf(String(result.detail), host));
        } else if (result !== undefined) {
          // A person may have resumed it meanwhile: its state tells.
          step.refused.add(host);
          lose(step, host, { at: now(), isOver: true }, textOf(String(result.detail), host));
          cut.push(host);
        } else {
          lose(step, host, { at: now(), isOver: true }, 'its job ended with no result');
          cut.push(host);
        }
      }
    }
    await keep(run, cut);
    return silence;
  }

  /**
   * Finds the jobs of the drains or the resumes whose answer was lost, and those that a late call has
   * started. Gives the hosts whose job could not be looked for, and whether it has asked node by node:
   * that takes time, and what was read before it is old.
   */
  async function findJobs(
    run: Run,
    nodes: Nodes
  ): Promise<{ unfound: ReadonlySet<string>; hasAsked: boolean }> {
    const { plan, name, at, step } = run;
    const { jobs, isSlurm, nodeOf, readAt } = nodes;
    adoptJobs(run, jobs.listed);
    // The list goes back to before the step: it has every job of it.
    if (jobs.since === null || jobs.since <= at - CLOCKS_MS) {
      return { unfound: new Set(), hasAsked: false };
    }
    // A node that is as the step wants it tells enough, and a call that may still come has no job to
    // find.
    const isDone = (host: string) => drainedByPlan(nodeOf(host), plan) === (name === 'drain');
    const unfound = new Set(
      [...step.lost.keys()].filter(
        (host) => isTold(step, host, readAt) && isSlurm(host) && !isDone(host)
      )
    );
    const found = { unfound, hasAsked: unfound.size > 0 };
    while (unfound.size > 0 && mayGoOn(run)) {
      const group = [...unfound].slice(0, AT_ONCE);
      const older = await Promise.all(group.map((host) => readJobsToAct(packs, host)));
      for (const [i, host] of group.entries()) {
        const said = older[i]!;
        if ('silent' in said) return found;
        adoptJobs(run, said.listed);
        unfound.delete(host);
      }
      for (const host of unfound) if (!step.open.has(host)) unfound.delete(host);
    }
    return found;
  }

  /** The call for `hosts` had no answer. When BBUI or its account is why, the pack did nothing. */
  function unheard(step: Under, pack: PlanPack, hosts: string[], line: string): string {
    const { silent } = silentOf(pack, line);
    for (const host of hosts) {
      lose(step, host, { at: now(), isOver: false }, silent);
      if (isOwnSilence(line)) step.lost.delete(host);
    }
    return silent;
  }

  /**
   * Those of these hosts of a resume that no drain of the plan holds, which the pack does late. The
   * others wait for its end, and their state tells then.
   */
  function withoutOwn({ plan, step }: Run, hosts: string[], listed: Jobs['listed']): string[] {
    const own = runningDrains(plan, listed);
    return hosts.filter((host) => {
      const isOwn = own.some(({ nodes }) => nodes?.has(host));
      if (isOwn) lose(step, host, { at: now(), isOver: true }, 'a job of the plan holds it');
      return !isOwn;
    });
  }

  /** Sends the drain or the resume of these nodes. */
  async function sendToSlurm(
    run: Run,
    targets: string[],
    { slurmAsOf }: Pick<Nodes, 'slurmAsOf'>,
    recheck = asRead
  ): Promise<void> {
    const { plan, name, step } = run;
    const { refusedOn } = step;
    // A node may have left Slurm since: the pack has to read it again first.
    if (refusedOn !== null && slurmAsOf <= refusedOn) return;
    step.refusedOn = null;
    let refusals = 0;
    for (const set of setsOf(targets)) {
      let names = set;
      while (names.length > 0) {
        if (!mayGoOn(run)) return;
        const still = await recheck(names);
        await keep(run, names);
        if (still === null) return;
        names = still;
        if (names.length === 0) break;
        if (!(await isWanted(run))) return;
        const answer = await packs.send<{ job?: unknown }>('POST', 'slurm', `api/${name}`, {
          hosts: fold(names),
          ...(name === 'drain' && { reason: signed(plan) }),
        });
        if ('silent' in answer) {
          explain(step, targets, unheard(step, 'slurm', names, answer.silent));
          return;
        }
        const refusal = refusalOf(answer);
        if (answer.status === 409) {
          explain(step, names, refusal);
          if (++refusals === MAX_REFUSALS) return;
          names = await withoutBusy(run, names, slurmAsOf);
          continue;
        }
        const job = answer.body?.job;
        if (answer.status >= 400 && refusedOn === null) {
          // One node is enough for the pack to refuse them all.
          explain(step, names, refusal);
          step.refusedOn = slurmAsOf;
        } else if (answer.status >= 400) for (const host of names) fail(step, host, refusal);
        else if (typeof job === 'string') for (const host of names) followJob(step, host, job);
        // Taken, and nothing says as what: the pack lists its jobs.
        else unheard(step, 'slurm', names, '');
        await keep(run, names);
        break;
      }
    }
  }

  /**
   * After the refusal of a whole call: follows the job of the plan when it is the one that runs,
   * fails the nodes that another job holds, and gives those to send again. A node whose job has ended
   * since Slurm was read may have been changed by somebody: it waits for the next read.
   */
  async function withoutBusy(run: Run, names: string[], slurmAsOf: number): Promise<string[]> {
    const { name, step } = run;
    const jobs = await readJobsToAct(packs);
    if ('silent' in jobs) {
      explain(step, names, jobs.silent);
      return [];
    }
    const { listed } = jobs;
    adoptJobs(run, listed);
    const open = names.filter((host) => step.open.has(host));
    const free = name === 'resume' ? withoutOwn(run, open, listed) : open;
    const rest = failBusy(step, free, listed);
    await keep(run, names);
    const changed = listed.filter(({ ended }) => ended !== null && ended * 1000 >= slurmAsOf);
    return rest.filter((host) => !changed.some(({ nodes }) => nodes === null || nodes.has(host)));
  }

  /** Asks Supervision for these hosts, one a call. `sendOne` gives why it has no outcome, or null. */
  async function sendEach(
    run: Run,
    targets: string[],
    sendOne: (host: string) => Promise<string | null>,
    written: Written = () => {},
    recheck = asRead
  ): Promise<void> {
    const { step } = run;
    for (const group of groupsOf(targets, AT_ONCE)) {
      if (!mayGoOn(run)) return;
      const names = await recheck(group);
      if (names === null || !(await isWanted(run))) return;
      const silences = await Promise.all(names.map(sendOne));
      written(
        names.filter((_, i) => silences[i] === null),
        names.filter((host, i) => silences[i] !== null && step.lost.has(host))
      );
      await keep(run, group);
      const [silent, another] = silences.filter((line) => line !== null);
      // The pack is in trouble: the other plans go on meanwhile.
      if (another !== undefined) {
        explain(step, targets, silent!);
        return;
      }
    }
  }

  /** Puts the host in maintenance, or ends the one it is in, for a return. */
  async function sendMaintenance({ plan, name, step }: Run, host: string): Promise<string | null> {
    const method = name === 'stop' ? 'DELETE' : 'POST';
    const path = `${hostPath(host)}/maintenance`;
    const answer = await packs.send(method, 'supervision', path, { reason: signed(plan) });
    if ('silent' in answer) return unheard(step, 'supervision', [host], answer.silent);
    if (answer.status === 409) {
      // It may be as the step wants it: an earlier call, whose answer came too late, or a person.
      const detail = await readHost(packs, host);
      if (detail !== null && 'silent' in detail) {
        lose(step, host, { at: now(), isOver: true }, detail.silent);
        return detail.silent;
      }
      const isOwn = inPlanMaintenance({ maintenance: detail && maintenanceOf(detail) }, plan);
      if (isOwn && name !== 'stop') take(step, host);
      else if (!isOwn && name === 'stop') mark(step, host, CHANGED);
      else fail(step, host, refusalOf(answer, host));
    } else if (answer.status >= 400) fail(step, host, refusalOf(answer, host));
    else take(step, host);
    return null;
  }

  const sendMaintenances = (run: Run, targets: string[], written?: Written, recheck?: Recheck) =>
    sendEach(run, targets, (host) => sendMaintenance(run, host), written, recheck);

  return {
    mayGoOn,
    follow,
    findJobs,
    unheard,
    withoutOwn,
    sendToSlurm,
    sendEach,
    sendMaintenances,
  };
}

export type Calls = ReturnType<typeof createCalls>;
