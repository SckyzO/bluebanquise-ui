// A read of Loki that repeats: how far back each round goes, and which of its lines are new.
import { LOG_QUERY_LIMIT } from '../data/logQuery';
import type { Clock } from './clock';

/** How late a line may reach Loki, after its own time, and still be read. */
const OVERLAP_MS = 10_000;
/** Loki refuses a longer window, unless its `max_query_length` (30 days and 1 h) says otherwise. */
const REACH_MAX_MS = 30 * 24 * 3_600_000;

/** A duration as Loki takes it. */
export const duration = (ms: number) => `${Math.ceil(ms / 1000)}s`;

type Dated = { id: string; ts: number };

export type Overlap = {
  /** Begins a round, of one question or several. One that gets no answer is left as it is. */
  round(): {
    /** The `since` of a question of `LOG_QUERY_LIMIT` lines that leaves now. */
    since(): string;
    /**
     * Ends the round: the next one goes on from its start. `answers` has the lines of each question.
     * `added`: the ids of those not given before. `more`: Loki has others, older, left out.
     */
    end(answers: readonly (readonly Dated[])[]): { added: ReadonlySet<string>; more: boolean };
  };
};

/** `reachMs`: how far before now the first round goes. */
export function createOverlap(clock: Pick<Clock, 'now'>, reachMs = OVERLAP_MS): Overlap {
  /** When the last answered round began, and how far before that the next one goes. */
  let last = { at: clock.now(), reachMs };
  /** The time of each line given that the next round can bring back, by its id. */
  const given = new Map<string, number>();
  let newest = -Infinity;
  /** By Loki's clock, a time that is not after the one the next round has to read from. */
  let floor = -Infinity;

  return {
    round() {
      const startedAt = clock.now();
      let isCut = false;
      return {
        since() {
          const elapsedMs = clock.now() - last.at;
          const wanted = Math.max(0, elapsedMs) + last.reachMs;
          // A clock set back since then leaves a time that nobody can tell unread.
          isCut ||= elapsedMs < 0 || wanted > REACH_MAX_MS;
          return duration(Math.min(wanted, REACH_MAX_MS));
        },
        end(answers) {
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
          // Loki gives no line from after its own time: when the round began, that was the time of
          // the newest one at least, less what the round took.
          const tookMs = Math.max(0, clock.now() - startedAt);
          floor = Math.max(floor, newest - tookMs - OVERLAP_MS);
          for (const [id, ts] of given) if (ts < floor) given.delete(id);
          last = { at: startedAt, reachMs: OVERLAP_MS };
          return { added: new Set(fresh.map(({ id }) => id)), more };
        },
      };
    },
  };
}
