import type { RangeAnswer } from './useRangeQuery';

/**
 * Why the last refresh of one of these series failed, the first one's first; null when none did. A
 * series that never answered is not counted: it has nothing on screen that could be old.
 */
export function refreshErrorOf(...answers: Pick<RangeAnswer, 'series' | 'error'>[]): string | null {
  return answers.find((a) => a.series !== null && a.error !== null)?.error ?? null;
}
