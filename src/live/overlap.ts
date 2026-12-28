// The logs that a page follows, round after round: how far back each goes, and its new lines.
import { LOG_QUERY_LIMIT } from '../data/logQuery';
import type { Clock } from './clock';

/** How late a line may reach Loki, after its own time, and still be read. */
const OVERLAP_MS = 10_000;
/**
 * The same once Loki was down, beside the length of the outage. Alloy sends again what Loki did not
 * take, and gives a batch up after ten tries (`max_backoff_retries`), in about ten minutes. The
 * batches that wait behind it can be as old as the outage.
 */
const RESENT_MS = 900_000;
/** The length of an outage that counts at most. */
const OUTAGE_MAX_MS = 3_600_000;
/** How late a line may come at most and still be read. */
export const LATEST_MS = RESENT_MS + OUTAGE_MAX_MS;
/** For how long after Loki is back: Alloy waits 5 min at most between two (`max_backoff_period`). */
const WIDE_MS = 330_000;
/** `since` counts from when Loki reads it: a question longer out than that may have missed lines. */
const SLOW_MS = 5_000;
/** Loki refuses a longer window, unless its `max_query_length` (30 days and 1 h) says otherwise. */
const REACH_MAX_MS = 30 * 24 * 3_600_000;
/** After so many failures in a row, all the time since the last answer may be too long to search. */
const FAILURES_MAX = 4;
/** What a round asks for then, until one is answered. */
const LAST_MS = 60_000;

/** A duration as Loki takes it. */
export const duration = (ms: number) => `${Math.ceil(ms / 1000)}s`;

type Dated = { id: string; ts: number };

export type Overlap = {
  /** Begins a round, of one question or several. One that is given up is left as it is. */
  round(): {
    /** The `since` of a question of `LOG_QUERY_LIMIT` lines that leaves now. */
    since(): string;
    /** Takes the lines of that question, as soon as they come. */
    answered(lines: readonly Dated[]): void;
    /**
     * Ends the round: the next one goes on from its start. `added`: the ids of the lines not given
     * before. `more`: Loki has others, older, left out.
     */
    end(): { added: ReadonlySet<string>; more: boolean };
  };
  /** The last round had no answer, or a refusal. */
  failed(): void;
};

export function createOverlap(clock: Pick<Clock, 'now'>): Overlap {
  /** The lines from before are not asked for. */
  let firstAt = clock.now() - OVERLAP_MS;
  /** The start of the last answered round. */
  let lastAt = clock.now();
  /** How many rounds failed since. */
  let failures = 0;
  /** Until when lines may come from before a failure, or a slow answer. */
  let wideUntil = -Infinity;
  /** How late they may be until then. */
  let wideMs = RESENT_MS;
  /** The time of each line given that a round can bring back, by its id. */
  const given = new Map<string, number>();
  /** By Loki's clock: what is older was given, or is not to be. */
  let floor = -Infinity;

  return {
    failed: () => void (failures += 1),
    round() {
      const startedAt = clock.now();
      // Not for ever: a Loki that fails may do so on long windows.
      const isWide = startedAt < wideUntil && failures < 2;
      const from = Math.max(firstAt, lastAt - (isWide ? wideMs : OVERLAP_MS));
      const reachMs = failures < FAILURES_MAX ? REACH_MAX_MS : LAST_MS;
      const answers: (readonly Dated[])[] = [];
      let leftAt = startedAt;
      let isSlow = false;
      let isBack = false;
      let isCut = false;
      return {
        since() {
          leftAt = clock.now();
          // A clock set back since then leaves a time that nobody can tell unread.
          isBack ||= leftAt < lastAt;
          const wanted = Math.max(OVERLAP_MS, leftAt - from);
          isCut ||= isBack || wanted > reachMs;
          return duration(Math.min(wanted, reachMs));
        },
        answered(lines) {
          isSlow ||= clock.now() - leftAt > SLOW_MS;
          answers.push(lines);
        },
        end() {
          const now = clock.now();
          const isOld = ({ id, ts }: Dated) => given.has(id) || ts < floor;
          // A full answer that reaches a line given before has all those written since that one. One
          // written before it that reached Loki late can be missing.
          const more =
            isCut || answers.some((lines) => lines.length >= LOG_QUERY_LIMIT && !lines.some(isOld));
          const fresh = answers.flat().filter((line) => !isOld(line));
          for (const { id, ts } of fresh) given.set(id, ts);

          // One or two rounds failed within the wide time or just after it, and a short one is
          // answered: to open it again could go on for ever.
          const isTooWide = !isWide && failures > 0 && failures < 3 && lastAt < wideUntil;
          // Of two outages close together the longer counts, not their sum: lines can be lost.
          if (failures > 0 && !isTooWide) {
            wideMs = Math.max(wideMs, RESENT_MS + Math.min(now - lastAt, OUTAGE_MAX_MS));
            wideUntil = now + WIDE_MS;
          } else if (now >= wideUntil) {
            wideMs = RESENT_MS;
            // A slow answer to a wide round does not make the next ones wide in turn.
            if (isSlow && !isWide && failures === 0) wideUntil = now + WIDE_MS;
          }
          if (isBack) {
            wideUntil = -Infinity;
            firstAt = startedAt - OVERLAP_MS;
          }

          // Loki gives no line from after its own time: when the round began, that was the time of
          // the newest one at least, less what the round took. And one question gives the newest
          // lines alone, so none from before as many as it holds.
          const times = [...given.values()].sort((a, b) => b - a);
          const [newest = -Infinity] = times;
          const last = answers.length === 1 ? times[LOG_QUERY_LIMIT - 1] : undefined;
          const tookMs = Math.max(0, now - startedAt);
          floor = Math.max(floor, newest - tookMs - wideMs, last ?? -Infinity);
          for (const [id, ts] of given) if (ts < floor) given.delete(id);

          failures = 0;
          lastAt = startedAt;
          return { added: new Set(fresh.map(({ id }) => id)), more };
        },
      };
    },
  };
}
