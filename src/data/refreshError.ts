import type { ReadState } from './model';
import { refusalText } from './noData';
import { holds } from './normalize/parts';
import { isQuiet } from './outages';
import type { RangeAnswer } from './useRangeQuery';

/**
 * Why the last refresh of one of these series failed, the first one's first; null when none did. A
 * series that never answered is not counted: it has nothing on screen that could be old.
 */
export function refreshErrorOf(...answers: Pick<RangeAnswer, 'series' | 'error'>[]): string | null {
  return answers.find((a) => a.series !== null && a.error !== null)?.error ?? null;
}

/**
 * Why what stays on screen is old: null while the read works, before its first answer, and while
 * BBUI, which failed, has not asked the source again. For a read of one host, whose silence no
 * banner says.
 */
export function heldError({ asOf, failure }: ReadState, source: string): string | null {
  if (asOf === null || !holds(failure) || failure.unsure) return null;
  return refusalText(failure, source) ?? failure.message;
}

/** The same for a list whose banner says that its source has gone quiet: null for that. */
export function readRefreshError(read: ReadState, source: string): string | null {
  return read.failure !== null && isQuiet(read.failure) ? null : heldError(read, source);
}
