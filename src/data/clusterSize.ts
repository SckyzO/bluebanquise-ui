// What changes with the size of the cluster, and its numbers in words.
import type { Config } from '../config';

/**
 * `small`: few enough for a tile each. `large`: too many to draw or list one by one, so the pages
 * read them by rack, and put the whole racks first in each stage.
 */
export type SizeClass = 'small' | 'medium' | 'large';

export function sizeClass(hosts: number, { hostsMax, marksMax }: Config['maps']): SizeClass {
  if (hosts <= hostsMax) return 'small';
  return hosts > marksMax ? 'large' : 'medium';
}

/** "488", "9 447": a no-break space between the thousands. */
export const countText = (n: number): string => String(n).replace(/\B(?=(\d{3})+$)/g, '\u00a0');

/** Whole up to 9 999, then "12k", "1.2M": rounded down, never more than there is. */
export const shortCountText = (n: number): string => {
  if (n < 10_000) return countText(n);
  return n < 1_000_000 ? `${Math.floor(n / 1000)}k` : `${Math.floor(n / 100_000) / 10}M`;
};
