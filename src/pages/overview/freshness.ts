import { formatClock } from '../../app/time';
import type { SourceTile } from '../../data/model';
import { isStale } from '../../data/rules';

/** `none`: the source never answered (`asOf` 0), which beats `stale`, never "stale since 1970". */
export type Freshness = 'ok' | 'stale' | 'none';

export function freshness(tile: SourceTile, now: number): Freshness {
  if (tile.asOf === 0) return 'none';
  return isStale(tile.asOf, tile.refresh, now) ? 'stale' : 'ok';
}

function plural(n: number, unit: string): string {
  return `${n} ${unit}${n === 1 ? '' : 's'}`;
}

function elapsed(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  if (seconds < 60) return plural(seconds, 'second');
  if (seconds < 3600) return plural(Math.floor(seconds / 60), 'minute');
  if (seconds < 86_400) return plural(Math.floor(seconds / 3600), 'hour');
  return plural(Math.floor(seconds / 86_400), 'day');
}

/**
 * What the dot of a tile says, for its tooltip and its accessible name. `pack` is the name of a
 * pack ("Slurm"): a pack gives its data time and its refresh period, a tool only the time of its
 * last answer. The version is there when the source gives one.
 */
export function freshnessText(
  tile: SourceTile,
  now: number,
  timeZone: string | undefined,
  pack?: string
): string {
  if (freshness(tile, now) === 'none') return 'No data from this source.';
  const at = formatClock(tile.asOf, timeZone);
  if (pack === undefined) return `Last answer at ${at}.`;
  const version = tile.version !== null ? ` ${pack} pack ${tile.version}.` : '';
  return `Data from ${at}, ${elapsed(now - tile.asOf)} ago. Refreshes every ${tile.refresh} s.${version}`;
}
