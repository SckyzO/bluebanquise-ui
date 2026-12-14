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

export function formatClock(t: number, timeZone: string | undefined): string {
  return new Intl.DateTimeFormat('en-GB', { timeStyle: 'medium', timeZone }).format(t);
}
