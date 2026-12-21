// How old an item is, in words and in color, and how long nobody wrote about it: Now's Age and
// Last update columns, by the thresholds of Settings.
import type { OperationsConfig } from '../../config';
import { HOUR } from '../../data/validate';
import type { Item } from './types';

const MINUTE = 60_000;
const DAY = 24 * HOUR;

/** "<1 min", "41 min", "3 h", "2 h 06", "1 d 3 h": rounded down, as an age is. */
export function formatDuration(ms: number): string {
  // Below a minute, a clock a little ahead of the signal's source included.
  if (ms < MINUTE) return '<1 min';
  if (ms < HOUR) return `${Math.floor(ms / MINUTE)} min`;
  if (ms < DAY) {
    const h = Math.floor(ms / HOUR);
    const min = Math.floor((ms % HOUR) / MINUTE);
    return min === 0 ? `${h} h` : `${h} h ${String(min).padStart(2, '0')}`;
  }
  const d = Math.floor(ms / DAY);
  const h = Math.floor((ms % DAY) / HOUR);
  return h === 0 ? `${d} d` : `${d} d ${h} h`;
}

/** Green under `ageAmberMin`, amber under `ageRedMin`, red from it on. */
export function ageTone(ms: number, config: OperationsConfig): 'success' | 'warning' | 'danger' {
  if (ms < config.ageAmberMin * MINUTE) return 'success';
  return ms < config.ageRedMin * MINUTE ? 'warning' : 'danger';
}

/**
 * How long nobody wrote about the item: since its last update, or since it started with none, once
 * that reaches `noUpdateMin`; null before. The caller asks it for a Taken item only.
 */
export function noUpdateFor(
  item: Item,
  lastUpdateAt: number | null,
  now: number,
  config: OperationsConfig
): number | null {
  const ms = now - (lastUpdateAt ?? item.start);
  return ms >= config.noUpdateMin * MINUTE ? ms : null;
}

/** The color of a Taken item nobody wrote about: its Last update, and the Taken counter's line. */
export const NO_UPDATE_TONE = 'text-amber-700 dark:text-amber-400';

/** "No update for 2 h 10". */
export function noUpdateText(ms: number): string {
  return `No update for ${formatDuration(ms)}`;
}
