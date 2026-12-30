import { fromWallClock, wallClock } from '../data/day';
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

const days = new Map<string, Intl.DateTimeFormat>();

// Fixed, as the month names of `en-GB` change with the ICU data ("Sept" in recent ones).
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

type DayPart = 'year' | 'day' | 'month' | 'hour' | 'minute';

/** A part of `t`'s date and time in `timeZone`, from one formatter per zone. */
function dayPart(t: number, type: DayPart, timeZone: string | undefined): string {
  const key = timeZone ?? LOCAL_KEY;
  let day = days.get(key);
  if (day === undefined) {
    day = new Intl.DateTimeFormat('en-GB', {
      year: 'numeric',
      day: 'numeric',
      month: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
      timeZone,
    });
    days.set(key, day);
  }
  return day.formatToParts(t).find((p) => p.type === type)?.value ?? '';
}

const clockOf = (t: number, timeZone: string | undefined) =>
  `${dayPart(t, 'hour', timeZone)}:${dayPart(t, 'minute', timeZone)}`;
const dayOf = (t: number, timeZone: string | undefined) =>
  `${dayPart(t, 'day', timeZone)} ${MONTHS[Number(dayPart(t, 'month', timeZone)) - 1] ?? ''}`;

/**
 * An absolute time in a sentence: `09:12` on the same day as `now`, `14 Dec 09:12` before it. The
 * day is compared in `timeZone`, not in the browser's. UTC says so, through `zoneSuffix`.
 */
export function formatWhen(t: number, now: number, timeZone: string | undefined): string {
  const same = (type: DayPart) => dayPart(t, type, timeZone) === dayPart(now, type, timeZone);
  const sameDay = same('day') && same('month') && same('year');
  return sameDay ? clockOf(t, timeZone) + zoneSuffix(timeZone) : formatDayTime(t, timeZone);
}

/** The calendar day of `t` in `timeZone`, as a count of days, to tell how many days apart two are. */
const dayNumber = (t: number, timeZone: string | undefined): number =>
  Date.UTC(
    Number(dayPart(t, 'year', timeZone)),
    Number(dayPart(t, 'month', timeZone)) - 1,
    Number(dayPart(t, 'day', timeZone))
  ) / 86_400_000;

/**
 * A time within the week ahead of `now`, as a plan's start: `14:00` today, `Sat 08:00` on a day less
 * than 7 calendar days on, `18 Dec 08:00` from 7 days on, when the weekday would be today's. The days
 * are counted in `timeZone`, not in the browser's. UTC says so, through `zoneSuffix`.
 */
export function formatWithinWeek(t: number, now: number, timeZone: string | undefined): string {
  const ahead = dayNumber(t, timeZone) - dayNumber(now, timeZone);
  if (ahead <= 0) return formatWhen(t, now, timeZone);
  if (ahead < 7) return formatAxis(t, 7 * 86_400_000, timeZone) + zoneSuffix(timeZone);
  return formatWhen(t, now, timeZone);
}

/** A day within the last months: `11 Dec`. */
export function formatDay(t: number, timeZone: string | undefined): string {
  return dayOf(t, timeZone);
}

/** An absolute time within the last months, the day whatever it is: `11 Dec 08:59`, UTC says so. */
export function formatDayTime(t: number, timeZone: string | undefined): string {
  return `${dayOf(t, timeZone)} ${clockOf(t, timeZone)}${zoneSuffix(timeZone)}`;
}

/**
 * An absolute time in full, for a record kept for good (the logbook): `14 Dec 2026 09:12`, the
 * day and the year whatever the day, in `timeZone`. UTC says so, through `zoneSuffix`.
 */
export function formatFull(t: number, timeZone: string | undefined): string {
  return `${dayOf(t, timeZone)} ${dayPart(t, 'year', timeZone)} ${clockOf(t, timeZone)}${zoneSuffix(timeZone)}`;
}

// The pickers draw in the browser's zone: a day is a `Date` at its midnight there, as DatePicker
// takes it, and a clock is "HH:MM", as TimePicker takes it. A time is composed from them in the
// Times zone with `Date.UTC` and `fromWallClock`, and read back with `wallClock`, never through a
// `Date` of the browser's zone, where a time the browser's zone skips in spring moves an hour.

const two = (n: number) => String(n).padStart(2, '0');

/** The time `day` at `clock` ("08:00") stands for in `timeZone`, or NaN with no time. */
export function timeOf(day: Date, clock: string, timeZone: string | undefined): number {
  const match = /^(\d{2}):(\d{2})$/.exec(clock);
  if (match === null) return NaN;
  const [hours, minutes] = [Number(match[1]), Number(match[2])];
  return fromWallClock(
    Date.UTC(day.getFullYear(), day.getMonth(), day.getDate(), hours, minutes),
    timeZone
  );
}

/**
 * The day of `t` in `timeZone`, as DatePicker takes it: the midnight of its wall-clock date, never
 * the whole wall clock in the browser's zone, where a time the browser skips just before midnight,
 * as Nuuk does in spring, lands on the next day.
 */
export function pickerDay(t: number, timeZone: string | undefined): Date {
  const wall = new Date(wallClock(t, timeZone));
  return new Date(wall.getUTCFullYear(), wall.getUTCMonth(), wall.getUTCDate());
}

/** A day DatePicker gives, at its midnight, as a dialog holds it. */
export function pickedDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

/** A day of DatePicker as the app writes it: "12 Dec 2026". */
export function formatPickerDay(d: Date): string {
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

/** The clock of `t` in `timeZone`, as TimePicker takes it: "08:00". */
export function pickerClock(t: number, timeZone: string | undefined): string {
  const wall = new Date(wallClock(t, timeZone));
  return `${two(wall.getUTCHours())}:${two(wall.getUTCMinutes())}`;
}
