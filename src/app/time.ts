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
