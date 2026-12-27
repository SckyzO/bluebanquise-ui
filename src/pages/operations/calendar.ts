// The Planned tab's days, `YYYY-MM-DD`, as the week of the URL is written. The calendar draws in the
// zone of the Times preference and takes and gives moments: these turn one into the other.
import { fromWallClock, wallClock } from '../../data/day';

const DAY = 86_400_000;
const NOON = DAY / 2;

/** The day of `t` in `timeZone` (`undefined`: the browser's own zone). */
export function dayKey(t: number, timeZone: string | undefined): string {
  return new Date(wallClock(t, timeZone)).toISOString().slice(0, 10);
}

/**
 * A moment of `day` in `timeZone`, for the calendar's `date`: noon, as a zone can skip midnight on
 * the day its clocks change.
 */
export function momentOf(day: string, timeZone: string | undefined): Date {
  return new Date(fromWallClock(Date.parse(day) + NOON, timeZone));
}

/** The Monday of the week that holds `day`. */
export function mondayOf(day: string): string {
  const t = Date.parse(day);
  // getUTCDay: Sunday is 0, and belongs to the week before.
  return new Date(t - ((new Date(t).getUTCDay() + 6) % 7) * DAY).toISOString().slice(0, 10);
}
