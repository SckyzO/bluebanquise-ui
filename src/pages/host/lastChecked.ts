import type { ProbeResult } from '../../data/model';

/**
 * What a probe that was not checked found when it last was, null when its pack does not say. `when`
 * writes a time.
 */
export function lastCheckedText(
  { lastChecked }: Pick<ProbeResult, 'lastChecked'>,
  when: (t: number) => string
): string | null {
  if (lastChecked === undefined) return null;
  const { ok, at } = lastChecked;
  return `${ok ? 'Passed' : 'Failed'} when last checked${at === null ? '' : `, ${when(at)}`}`;
}
