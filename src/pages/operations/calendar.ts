// The Planned tab's dates. Cosmos's EventCalendar draws a `Date` at its fields in the browser's
// zone and takes no zone of its own: with another zone chosen in Times, the tab hands it dates
// whose browser fields show the wall clock of that zone, and reads its dates back the same way.
import { wallClock } from '../../data/day';

const DAY = 86_400_000;

/**
 * A `Date` whose fields in the browser's zone show the wall clock of `t` in `timeZone`, with the
 * offset of `t`'s own date, so a plan at 08:00 sits at 08:00 on either side of a change of daylight
 * saving time. `undefined` is the browser's zone: `t` as it is. A time that falls in the hour the
 * browser skips in spring is drawn an hour late.
 */
export function toCalendarDate(t: number, timeZone: string | undefined): Date {
  if (timeZone === undefined) return new Date(t);
  const wall = new Date(wallClock(t, timeZone));
  return new Date(
    wall.getUTCFullYear(),
    wall.getUTCMonth(),
    wall.getUTCDate(),
    wall.getUTCHours(),
    wall.getUTCMinutes(),
    wall.getUTCSeconds(),
    wall.getUTCMilliseconds()
  );
}

/** The time a date of the calendar shows in `timeZone`, in ms: what `toCalendarDate` undoes. */
export function fromCalendarDate(d: Date, timeZone: string | undefined): number {
  if (timeZone === undefined) return d.getTime();
  const wall = Date.UTC(
    d.getFullYear(),
    d.getMonth(),
    d.getDate(),
    d.getHours(),
    d.getMinutes(),
    d.getSeconds(),
    d.getMilliseconds()
  );
  // Back from the wall clock by the zone's offset there, then by the change of offset in between.
  const guess = wall - (wallClock(wall, timeZone) - wall);
  return guess + (wall - wallClock(guess, timeZone));
}

/** The Monday of a day `YYYY-MM-DD`, as a date of the calendar, at midnight. */
export function mondayOf(day: string): Date {
  const [year, month, date] = day.split('-').map(Number);
  const t = Date.UTC(year, month - 1, date);
  // getUTCDay: Sunday is 0, and belongs to the week before.
  const monday = new Date(t - ((new Date(t).getUTCDay() + 6) % 7) * DAY);
  return new Date(monday.getUTCFullYear(), monday.getUTCMonth(), monday.getUTCDate());
}

/** The day of a date of the calendar, `YYYY-MM-DD`, from its fields in the browser's zone. */
export function dayKey(d: Date): string {
  const two = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}
