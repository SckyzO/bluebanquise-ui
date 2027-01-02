// How old an item is, in words and in color, and how long nobody wrote about it: Now's Age and
// Last update columns, by the thresholds of Settings.
import type { OperationsConfig } from '../../config';
import { formatDuration } from '../../data/age';
import type { Item } from './types';

const MINUTE = 60_000;

/** Green under `ageAmberMin`, amber under `ageRedMin`, red from it on. */
export function ageTone(ms: number, config: OperationsConfig): 'success' | 'warning' | 'danger' {
  if (ms < config.ageAmberMin * MINUTE) return 'success';
  return ms < config.ageRedMin * MINUTE ? 'warning' : 'danger';
}

/**
 * How long nobody wrote about the item: since its last update, or since it started with none, once
 * that reaches `noUpdateMin`; null before. The caller asks it for an Assigned item only.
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

/**
 * The color of an Assigned item nobody wrote about: its Last update, and the Assigned counter's
 * line.
 */
export const NO_UPDATE_TONE = 'text-amber-700 dark:text-amber-400';

/** "No update for 2 h 10". */
export function noUpdateText(ms: number): string {
  return `No update for ${formatDuration(ms)}`;
}
