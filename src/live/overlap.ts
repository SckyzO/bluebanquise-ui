// A read of Loki that repeats: how far back each round goes, and which of its lines are new.
import { LOG_QUERY_LIMIT } from '../data/logQuery';
import type { Clock } from './clock';

/** How late a line may reach Loki, after its own time, and still be read. */
const OVERLAP_MS = 10_000;
/**
 * The same once Loki was down. Alloy sends again what it could not, and waits up to 5 min between
 * two tries (`max_backoff_period`).
 */
export const RESEND_MS = 330_000;
/**
 * How long after a silence others can still put off the end of its `RESEND_MS`. Alloy drops a line
 * after ten tries, in about ten minutes; without an end, a Loki that fails now and then would be
 * asked for more and more.
 */
const HELD_MAX_MS = 3_600_000;
/** `since` counts from when Loki reads it: a question longer out than that may have missed lines. */
const SLOW_MS = 5_000;
/** Loki refuses a longer window, unless its `max_query_length` (30 days and 1 h) says otherwise. */
const REACH_MAX_MS = 30 * 24 * 3_600_000;

/** A duration as Loki takes it. */
export const duration = (ms: number) => `${Math.ceil(ms / 1000)}s`;

type Dated = { id: string; ts: number };

/** Where a round reads from. */
type From = {
  /** The start of an answered round, and how far before it: on the browser's clock. */
  at: number;
  reachMs: number;
  /** By Loki's clock, a time that is not after that one. */
  floor: number;
};

export type Overlap = {
  /** Begins a round, of one question or several. One that gets no answer is left as it is. */
  round(): {
    /** The `since` of a question of `LOG_QUERY_LIMIT` lines that leaves now. */
    since(): string;
    /**
     * Ends the round: the next one goes on from its start, or from further back for a time after a
     * silence. `answers` has the lines of each question. `added`: the ids of those not given before.
     * `more`: Loki has others, older, left out.
     */
    end(answers: readonly (readonly Dated[])[]): { added: ReadonlySet<string>; more: boolean };
  };
};

/**
 * `lateMs`: how late a line may come, without a silence, and still be read. `reachMs`: how far before
 * now the first round goes.
 */
export function createOverlap(
  clock: Pick<Clock, 'now'>,
  { lateMs = OVERLAP_MS, reachMs = lateMs }: { lateMs?: number; reachMs?: number } = {}
): Overlap {
  /** From the last answered round. */
  let last: From = { at: clock.now(), reachMs, floor: -Infinity };
  /** From before each silence whose lines may still come: until when, which `endsBy` bounds. */
  let held: { from: From; until: number; endsBy: number }[] = [];
  let isUnanswered = false;
  /** The time of each line given that the next round can bring back, by its id. */
  const given = new Map<string, number>();
  let newest = -Infinity;

  const froms = () => [last, ...held.map(({ from }) => from)];
  const floorNow = () => Math.min(...froms().map(({ floor }) => floor));

  return {
    round() {
      const startedAt = clock.now();
      const wasSilent = isUnanswered;
      isUnanswered = true;
      let isCut = false;
      let isBack = false;
      /** When the first question left: the wait for its turn costs no line. */
      let leftAt: number | null = null;
      return {
        since() {
          const at = clock.now();
          leftAt ??= at;
          // A clock set back since then leaves a time that nobody can tell unread.
          isBack ||= at < last.at;
          const wanted = Math.max(
            ...froms().map((from) => Math.max(0, at - from.at) + from.reachMs)
          );
          isCut ||= isBack || wanted > REACH_MAX_MS;
          return duration(Math.min(wanted, REACH_MAX_MS));
        },
        end(answers) {
          const at = clock.now();
          const isSlow = leftAt !== null && at - leftAt > SLOW_MS;
          const floor = floorNow();
          const isOld = ({ id, ts }: Dated) => given.has(id) || ts < floor;
          // A full answer that reaches a line given before has all those written since that one. One
          // written before it that reached Loki late can be missing.
          const more =
            isCut || answers.some((lines) => lines.length >= LOG_QUERY_LIMIT && !lines.some(isOld));
          const fresh = answers.flatMap((lines) => lines.filter((line) => !isOld(line)));
          for (const { id, ts } of fresh) {
            given.set(id, ts);
            newest = Math.max(newest, ts);
          }

          isUnanswered = false;
          if (isBack) held = [];
          else if (wasSilent || isSlow) {
            const until = at + RESEND_MS;
            // The lines of an earlier silence may have met this one too.
            if (wasSilent) for (const one of held) one.until = Math.min(until, one.endsBy);
            held.push({ from: last, until, endsBy: at + HELD_MAX_MS });
          }
          held = held.filter(({ until }) => until > at);
          // Loki gives no line from after its own time: when the round began, that was the time of
          // the newest one at least, less what the round took.
          const tookMs = Math.max(0, at - startedAt);
          last = {
            at: startedAt,
            reachMs: lateMs,
            floor: Math.max(last.floor, newest - tookMs - lateMs),
          };
          const nextFloor = floorNow();
          for (const [id, ts] of given) if (ts < nextFloor) given.delete(id);
          return { added: new Set(fresh.map(({ id }) => id)), more };
        },
      };
    },
  };
}
