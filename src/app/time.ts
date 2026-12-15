import type { TimeZonePref } from './preferences';
import { usePreferences } from './preferencesContext';

// `undefined` is the browser's own zone, which is what Intl and the Cosmos `timeZone` props
// take for "local".
export function timeZoneOf(times: TimeZonePref): string | undefined {
  return times === 'utc' ? 'UTC' : undefined;
}

export function useTimeZone(): string | undefined {
  return timeZoneOf(usePreferences().preferences.times);
}

// What follows an absolute time that the app writes itself: UTC says so, the browser's own zone
// does not.
export const zoneSuffix = (timeZone: string | undefined): string =>
  timeZone === 'UTC' ? ' UTC' : '';

// A chart formats hundreds of points per render, and building a formatter costs far more than
// using one: keep one per zone. `undefined`, the browser's zone, has a key of its own.
const clocks = new Map<string, Intl.DateTimeFormat>();
const LOCAL_KEY = '\0local';

export function formatClock(t: number, timeZone: string | undefined): string {
  const key = timeZone ?? LOCAL_KEY;
  let clock = clocks.get(key);
  if (clock === undefined) {
    clock = new Intl.DateTimeFormat('en-GB', { timeStyle: 'medium', timeZone });
    clocks.set(key, clock);
  }
  return clock.format(t);
}

const axes = new Map<string, Intl.DateTimeFormat>();

/**
 * A time on the axis of a chart over `rangeMs`: seconds up to 1 h, `HH:MM` up to 24 h, and the
 * weekday with `HH:MM` beyond, as 7 days repeat the hours.
 */
export function formatAxis(t: number, rangeMs: number, timeZone: string | undefined): string {
  const style = rangeMs <= 3_600_000 ? 's' : rangeMs <= 86_400_000 ? 'm' : 'd';
  const key = `${style}/${timeZone ?? LOCAL_KEY}`;
  let axis = axes.get(key);
  if (axis === undefined) {
    axis = new Intl.DateTimeFormat('en-GB', {
      ...(style === 'd' ? { weekday: 'short' } : {}),
      hour: '2-digit',
      minute: '2-digit',
      ...(style === 's' ? { second: '2-digit' } : {}),
      hourCycle: 'h23',
      timeZone,
    });
    axes.set(key, axis);
  }
  return style === 'd' ? axis.format(t).replace(',', '') : axis.format(t);
}
