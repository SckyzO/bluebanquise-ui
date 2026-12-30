// A plan that has not started in time: it is left to a person, whose journal says why, or given up
// once its end has passed.
import { STORE_TEXT_MAX } from '../../src/data/validate';
import { minute } from '../../src/store/checks';
import {
  CATCH_UP_MS,
  NOT_STARTED,
  PLAN_USER,
  planEvent,
  type PlanMove,
} from '../../src/store/plans';
import type { Gap, PlanRow, Reads, Writes } from '../db/repository';
import { moveOf, type Steps } from './steps';

/** A shorter time without BBUI is a restart, and one minute would be both its ends. */
const MIN_GAP_MS = 60_000;

/** How much of the 15 minutes from `dueAt` passed without BBUI, ms. */
const taken = ({ from, to }: Gap, dueAt: number) =>
  Math.min(to, dueAt + CATCH_UP_MS) - Math.max(from, dueAt);

/** The time without BBUI that took the most of the 15 minutes from `dueAt`, or none. */
function outageOf(gaps: readonly Gap[], dueAt: number): Gap | undefined {
  return gaps
    .filter((gap) => gap.to - gap.from >= MIN_GAP_MS && taken(gap, dueAt) > 0)
    .sort((a, b) => taken(b, dueAt) - taken(a, dueAt))[0];
}

/**
 * What a pack said, or why it said nothing, within a sentence: on one line, whatever it has in it, and
 * with no end of its own.
 */
const within = (why: string) =>
  why
    .replace(/[\s\p{Cc}]+/gu, ' ')
    .replace(/^The /, 'the ')
    .replace(/\.$/, '');

/**
 * Why the plan has not started, as its entry says it. `why`: what kept its step from running last, when
 * this server knows it. It goes with an outage, which may have left some of the 15 minutes.
 */
function notStarted(dueAt: number, gaps: readonly Gap[], why: string | undefined): string {
  const outage = outageOf(gaps, dueAt);
  const reasons = [];
  if (outage !== undefined) {
    reasons.push(`BBUI was down from ${minute(outage.from)} to ${minute(outage.to)} UTC`);
  }
  if (why !== undefined) reasons.push(within(why));
  const due = `Not started: due at ${minute(dueAt)} UTC`;
  const text = reasons.length === 0 ? due : `${due}, ${reasons.join(', and ')}`;
  return text.length <= STORE_TEXT_MAX ? text : `${text.slice(0, STORE_TEXT_MAX - 1)}…`;
}

type Deps = {
  steps: Pick<Steps, 'audited' | 'rowOf'>;
  /** The time of day, ms. */
  now(): number;
};

export function createMissed({ steps, now }: Deps) {
  /**
   * Writes what becomes of a plan that no node has started, and clears its step: `from`, null for
   * none. Nothing when a person was faster.
   */
  const giveUp = (
    plan: PlanRow,
    from: PlanRow['step'],
    action: string,
    write: (
      rows: Reads & Writes,
      row: PlanRow,
      move: PlanMove | null,
      at: number
    ) => Promise<boolean>
  ): Promise<void> =>
    steps.audited(plan, action, async (rows) => {
      const row = await steps.rowOf(rows, plan.id, from);
      if (row === null) return null;
      const at = now();
      const closed = { ...row, step: null, work: new Map() };
      if (!(await write(rows, closed, moveOf(row, at), at))) return null;
      await rows.moveRevision();
      return row.id;
    });

  return {
    /** Leaves to a person a plan whose drain or start is too late. */
    leave: (plan: PlanRow, from: PlanRow['step'], why: string | undefined) =>
      giveUp(plan, from, 'plan.wait', async (rows, row, move, at) => {
        if (move?.type !== 'wait') return false;
        const text = notStarted(move.dueAt, await rows.gapsSince(move.dueAt), why);
        await rows.savePlan({ ...row, state: 'waiting' });
        await rows.addEntry(planEvent(row, row.hosts, 'not started', text, PLAN_USER, at));
        return true;
      }),

    /** Cancels a plan whose end has passed. Its return brings back what it had drained. */
    expire: (plan: PlanRow, from: PlanRow['step']) =>
      giveUp(plan, from, 'plan.expire', async (rows, row, move, at) => {
        if (move?.type !== 'expire') return false;
        const returning = row.drained.length > 0;
        const returningAt = returning ? at : null;
        await rows.savePlan({
          ...row,
          state: 'cancelled',
          cancelledAt: at,
          returning,
          returningAt,
        });
        await rows.addEntry(planEvent(row, row.hosts, 'cancelled', NOT_STARTED, PLAN_USER, at));
        if (!returning) await rows.freePlans(row.id, at);
        return true;
      }),
  };
}
