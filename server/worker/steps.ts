// What the steps of a plan share, those that take its nodes out and those of its return: the writes of
// the leader, whether a step still wants its calls, and the line of the log for one that waits.
import { PACK_NAMES } from '../../src/data/actionNames';
import { fold } from '../../src/data/nodeset';
import { CATCH_UP_MS, nextMove, PLAN_USER, readyAt } from '../../src/store/plans';
import { auditLine } from '../auth/audit';
import { CommitUnknown } from '../db/database';
import type { PlanRow, Reads, Repository, Writes, StepName } from '../db/repository';
import type { Run } from './calls';
import type { Lease } from './lease';
import type { Silent } from './silent';
import { isTakeOut, workOf, type TakeOut } from './under';

/** The longest that the calls of one plan last in a tick, ms: the other plans and the claims wait. */
export const CALLS_MS = 60_000;

/** When a return begins that the packs answer in this tick, ms: when the tick took up the plan. */
export const beganAt = ({ until }: Pick<Run, 'until'>): number => until - CALLS_MS;

export const moveOf = (row: PlanRow, at: number) => nextMove(row, at, readyAt(row));

/** Whether `name` is due in the plan at `at`, and not too late. */
export function isDue(row: PlanRow, name: TakeOut | 'end', at: number): boolean {
  const move = moveOf(row, at);
  return move?.type === 'run' && move.step === name;
}

type Deps = {
  lease: Lease;
  repository: Pick<Repository, 'planState'>;
  /** The time of day, ms. */
  now(): number;
  audit(line: string): void;
  log(line: string): void;
  /** The server stops: what has no answer keeps none. */
  stop: AbortSignal;
};

/**
 * After how long with no look at a plan its silences count no more, ms: the machine may have slept, or
 * the plan had nothing to ask. It counts from the end of the last look, which may itself take longer
 * than that when many reads have no answer.
 */
const LOOK_MS = 5 * 60_000;

/** What a server knows of the silences of Supervision for a plan, in times of day, ms. */
type Silences = {
  /** When the last look at the plan ended. */
  lookedAt: number;
  /** By host, since when Supervision gives no answer for it while it does for others. */
  mutes: Map<string, number>;
  /** By write and host, the first call with no answer since the last one that had one. */
  losses: Map<string, number>;
  /** When Supervision last answered a write of the return, for any host; null for never. */
  answeredAt: number | null;
};
const lossOf = (name: StepName, host: string) => `${name} ${host}`;

export function createSteps({ lease, repository, now, audit, log, stop }: Deps) {
  /** By plan, since when it waits for a pack, and whether the log says so. */
  const waits = new Map<string, { since: number; isLogged: boolean }>();

  const silences = new Map<string, Silences>();
  const silencesOf = ({ id }: PlanRow): Silences => {
    const known = silences.get(id) ?? {
      lookedAt: now(),
      mutes: new Map(),
      losses: new Map(),
      answeredAt: null,
    };
    silences.set(id, known);
    return known;
  };

  /** The plan waits for no pack any more. */
  const forgetWait = ({ id }: PlanRow) => void waits.delete(id);

  /** The plan is over, or nothing was asked for it in a while. */
  function forget({ id }: PlanRow): void {
    waits.delete(id);
    silences.delete(id);
  }

  return {
    forgetWait,

    forget,

    /** Goes on with the plan by `goOn`: its silences count from the last time, if that is recent. */
    async look(plan: PlanRow, goOn: () => Promise<void>): Promise<void> {
      const last = silences.get(plan.id);
      if (last !== undefined && now() - last.lookedAt > LOOK_MS) forget(plan);
      const known = silencesOf(plan);
      // The clock may have been set back.
      for (const times of [known.mutes, known.losses]) {
        for (const [key, at] of times) times.set(key, Math.min(at, now()));
      }
      if (known.answeredAt !== null) known.answeredAt = Math.min(known.answeredAt, now());
      try {
        await goOn();
      } finally {
        known.lookedAt = now();
      }
    },

    /** Supervision has answered for these hosts. */
    heard(plan: PlanRow, hosts: Iterable<string>): void {
      for (const host of hosts) silencesOf(plan).mutes.delete(host);
    },

    /**
     * A write of the return had an answer for the hosts of `answered`, and none for those of `lost`.
     * Gives those of `lost` to wait for no more: the first call for the host is 15 minutes old, and
     * Supervision has answered a write since. Without that, it may take none, and the host is fine.
     */
    written(plan: PlanRow, name: StepName, answered: string[], lost: string[]): string[] {
      const known = silencesOf(plan);
      const { losses } = known;
      if (answered.length > 0) known.answeredAt = now();
      for (const host of answered) losses.delete(lossOf(name, host));
      return lost.filter((host) => {
        const first = losses.get(lossOf(name, host)) ?? now();
        losses.set(lossOf(name, host), first);
        return now() - first >= CATCH_UP_MS && (known.answeredAt ?? 0) > first;
      });
    },

    /**
     * Whether nothing is left but hosts whose first call with no answer is 15 minutes old: it may take
     * the call for another host to tell whether Supervision answers any.
     */
    isUntold(plan: PlanRow, name: StepName, hosts: string[]): boolean {
      const { losses } = silencesOf(plan);
      const isOld = (host: string) => {
        const first = losses.get(lossOf(name, host));
        return first !== undefined && now() - first >= CATCH_UP_MS;
      };
      return hosts.length > 0 && hosts.every(isOld);
    },

    /**
     * Those of `hosts` that have had no answer for 15 minutes, by `isMute`, though Supervision
     * answers for others: they would hold the whole plan. When it is down nobody has an answer, and
     * the 15 minutes start again after it, those of the calls too.
     */
    overdue(
      plan: PlanRow,
      hosts: Iterable<string>,
      isDown: boolean,
      isMute: (host: string) => boolean
    ): Set<string> {
      const { mutes, losses } = silencesOf(plan);
      if (isDown) {
        mutes.clear();
        losses.clear();
      }
      const late = new Set<string>();
      for (const host of isDown ? [] : hosts) {
        if (!isMute(host)) {
          mutes.delete(host);
          continue;
        }
        const from = mutes.get(host) ?? now();
        mutes.set(host, from);
        if (now() - from >= CATCH_UP_MS) late.add(host);
      }
      return late;
    },

    /**
     * Writes as the leader, and says so in an audit line: `write` gives its message, or null for a
     * write that needs none.
     */
    async audited(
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
    },

    /** The row of the plan, while it has this step open still, or none for null. */
    async rowOf(rows: Reads, id: string, step: PlanRow['step']): Promise<PlanRow | null> {
      const row = await rows.plan(id);
      const isSame = row?.step?.name === step?.name && row?.step?.at === step?.at;
      return row !== undefined && isSame ? row : null;
    },

    /**
     * Writes what became of these hosts, for the server that takes over. With the first answer of a
     * return goes the time it began: a server that stops between two writes would lose it.
     */
    async keep(run: Run, hosts: readonly string[]): Promise<void> {
      const { plan, step } = run;
      const work = workOf(step, hosts);
      if (work.size === 0) return;
      const isAnswer = [...work.values()].some(({ job, note }) => job !== null || note !== null);
      const begins = plan.returning && plan.returningAt === null && isAnswer;
      await lease.asLeader(async (rows) => {
        await rows.setWork(plan.id, work);
        if (!begins) return;
        const row = await rows.plan(plan.id);
        if (row?.returningAt === null) await rows.savePlan({ ...row, returningAt: beganAt(run) });
      });
      if (begins) run.plan = { ...plan, returningAt: beganAt(run) };
    },

    /** Whether the step still wants its calls. A return is never too late, and nobody cancels it. */
    async isWanted({ plan, name, at }: Run): Promise<boolean> {
      const row = await repository.planState(plan.id);
      if (row?.step?.name !== name || row.step.at !== at) return false;
      if (!isTakeOut(name)) return row.returning;
      // The time is read last: the machine may have slept since the call before.
      return row.state === 'scheduled' && isDue(plan, name, now());
    },

    /** Says once, in the log, that `what` waits for a pack, until it answers. */
    sayWaiting(plan: PlanRow, what: string, silence: Silent | null): void {
      if (silence === null) {
        forgetWait(plan);
        return;
      }
      const { id } = plan;
      const wait = waits.get(id) ?? { since: now(), isLogged: false };
      wait.since = Math.min(wait.since, now());
      waits.set(id, wait);
      if (wait.isLogged || stop.aborted || now() - wait.since < CATCH_UP_MS) return;
      wait.isLogged = true;
      const { pack, silent } = silence;
      const minutes = CATCH_UP_MS / 60_000;
      log(
        `the ${what} of plan ${id} has waited for ${PACK_NAMES[pack]} for ${minutes} minutes: ${silent}`
      );
    },
  };
}

export type Steps = ReturnType<typeof createSteps>;
