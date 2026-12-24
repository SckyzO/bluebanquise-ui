import type { SourceTile } from '../data/model';
import { isStale } from '../data/rules';

/** `none`: the source never answered (`asOf` 0), which beats `stale`, never "stale since 1970". */
export type Freshness = 'ok' | 'stale' | 'none';

export function freshness(tile: SourceTile, now: number): Freshness {
  if (tile.asOf === 0 || tile.refresh === null) return 'none';
  return isStale(tile.asOf, tile.refresh, now) ? 'stale' : 'ok';
}

/** A refresh period in words, after "every". */
export function every(refresh: number): string {
  if (refresh < 60) return `${refresh} s`;
  const minutes = Math.round(refresh / 60);
  return minutes === 1 ? 'minute' : `${minutes} minutes`;
}

/**
 * What a pack's info mark says: its refresh period, and its version when it gives one. null when the
 * pack never answered: neither is known.
 */
export function refreshNote(tile: SourceTile, pack: string): string | null {
  if (tile.refresh === null) return null;
  const version = tile.version !== null ? ` ${pack} pack ${tile.version}.` : '';
  return `Refreshes every ${every(tile.refresh)}.${version}`;
}
