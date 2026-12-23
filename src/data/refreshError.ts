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
 * Why a list that stays on screen is old, when no banner says it: the source answers, and not with
 * the list. null while the read works, before its first answer, and for a source that has gone
 * quiet.
 */
export function readRefreshError({ asOf, failure }: ReadState, source: string): string | null {
  if (asOf === null || !holds(failure) || isQuiet(failure)) return null;
  return refusalText(failure, source) ?? failure.message;
}
