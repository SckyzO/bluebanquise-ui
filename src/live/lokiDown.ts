// When Loki was last down, as the read of the packs' actions tells: it goes on
// whatever the page, while the tab shows.
import { isSilence } from '../data/normalize/parts';
import { ReadError } from '../data/readError';
import type { Clock } from './clock';
import { WIDE_MS, type Gap } from './overlap';
import { GAP_MS } from './poller';

/** By the browser's clock. */
export type Down = Gap & {
  /** When the first question that failed left. */
  failedAt: number;
  /** Until when the lines written meanwhile may still reach Loki. */
  lateUntil: number;
};

export function createLokiDown(clock: Pick<Clock, 'now'>, periodMs: number) {
  let answeredAt: number | null = null;
  /**
   * The failures in a row since that answer, with no time between them when nobody asked. A lone one
   * is an accident, as for the banner.
   */
  let failures = 0;
  /** When the first of them left, and when the last one came. */
  let failedAt = 0;
  let lastFailedAt = 0;
  let down: Down | null = null;

  return {
    /** Runs a question of the repeated read, and notes how it goes. */
    async note<T>(signal: AbortSignal, ask: () => Promise<T>): Promise<T> {
      const leftAt = clock.now();
      try {
        const answer = await ask();
        const now = clock.now();
        // The clock was set back: that time is still to come.
        if (down !== null && now < down.to) down = null;
        if (failures > 1 && leftAt - lastFailedAt <= GAP_MS) {
          // Nobody knows for how long Loki was down before a first question that fails. Nor since the
          // last answer when the reads stopped in between, as in a hidden tab.
          const from = answeredAt === null ? -Infinity : Math.max(answeredAt, failedAt - periodMs);
          // The lines of an outage just before may still have been on their way at the last answer: no
          // page was told of it then, nor could be since.
          const isOpen = down !== null && answeredAt !== null && answeredAt < down.lateUntil;
          const before = isOpen ? down : null;
          down = {
            from: Math.min(from, before?.from ?? Infinity),
            to: now,
            failedAt: before?.failedAt ?? failedAt,
            lateUntil: now + WIDE_MS,
          };
        }
        failures = 0;
        answeredAt = now;
        return answer;
      } catch (error) {
        if (!signal.aborted && error instanceof ReadError && isSilence(error.kind)) {
          const now = clock.now();
          if (failures === 0 || leftAt - lastFailedAt > GAP_MS) {
            failures = 0;
            // When the machine slept on the question, nothing is known of the time it was out.
            failedAt = now - leftAt > GAP_MS ? now : leftAt;
          }
          failures += 1;
          lastFailedAt = now;
        }
        throw error;
      }
    },
    /** The last outage, once Loki answers again; two close together make one. */
    last: () => down,
  };
}
