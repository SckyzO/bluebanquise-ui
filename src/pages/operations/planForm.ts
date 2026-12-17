// The plan dialog's pure parts (spec §9): its times as the pickers hold them, where it opens, and
// what it says under the nodes and for a conflict.
// The pickers draw in the browser's zone: a day is a `Date` at its midnight there, as DatePicker
// takes it, and a clock is "HH:MM", as TimePicker takes it. A time is composed from them in the
// Times zone with `Date.UTC` and `fromWallClock`, and read back with `wallClock`, never through a
// `Date` of the browser's zone, where a time the browser's zone skips in spring moves an hour.
import { zoneSuffix } from '../../app/time';
import { fromWallClock, wallClock } from '../../data/day';
import type { Plan } from '../../data/model';
import { NO_SLURM_NODE, type PlanConflict } from '../../data/plans';
import { HOUR } from '../../data/validate';
import { nodeCount, planName } from './planned';

const DAY = 24 * HOUR;

/** The hour a plan starts at when nothing else says: tomorrow's, or an all-day slot's day's. */
const DEFAULT_HOUR = 8;
/** How long a new plan lasts until the user says otherwise. */
const DEFAULT_LENGTH = 4 * HOUR;
/** The people the nodes line names before it counts the rest. */
const USERS_NAMED = 3;

const two = (n: number) => String(n).padStart(2, '0');
/** "08:00", from a wall clock read as UTC. */
const clockOfWall = (wall: number) => {
  const d = new Date(wall);
  return `${two(d.getUTCHours())}:${two(d.getUTCMinutes())}`;
};

/** When the plan runs, as the pickers hold it. */
export interface When {
  startDay: Date;
  startClock: string;
  endDay: Date;
  endClock: string;
}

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
 * The day of `t` in `timeZone`, as DatePicker takes it: the midnight of its wall-clock date. Not
 * `toCalendarDate`'s day: that one builds the whole wall clock in the browser's zone, and a time
 * the browser skips just before midnight, as Nuuk does in spring, lands on the next day.
 */
export function pickerDay(t: number, timeZone: string | undefined): Date {
  const wall = new Date(wallClock(t, timeZone));
  return new Date(wall.getUTCFullYear(), wall.getUTCMonth(), wall.getUTCDate());
}

/** A plan from `start` to `end`, as the pickers hold it, in `timeZone`. */
export function whenOf(start: number, end: number, timeZone: string | undefined): When {
  return {
    startDay: pickerDay(start, timeZone),
    startClock: clockOfWall(wallClock(start, timeZone)),
    endDay: pickerDay(end, timeZone),
    endClock: clockOfWall(wallClock(end, timeZone)),
  };
}

/** A day of the calendar at the default hour, in `timeZone`: where an all-day slot opens. */
export function atDefaultHour(day: Date, timeZone: string | undefined): number {
  return timeOf(day, `${two(DEFAULT_HOUR)}:00`, timeZone);
}

/**
 * Where the dialog opens: at `at`, else tomorrow at the default hour, in the Times zone. The plan
 * lasts the default length.
 */
export function openingWhen(at: number | null, now: number, timeZone: string | undefined): When {
  let start = at;
  if (start === null) {
    const today = pickerDay(now, timeZone);
    const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
    start = atDefaultHour(tomorrow, timeZone);
  }
  return whenOf(start, start + DEFAULT_LENGTH, timeZone);
}

// They format wall clocks, read as UTC: never the browser's zone.
const WEEKDAY = new Intl.DateTimeFormat('en-GB', { weekday: 'short', timeZone: 'UTC' });
const WEEKDAY_DATE = new Intl.DateTimeFormat('en-GB', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});
/** The day of a wall clock, counted from 1970. */
const dayNumber = (wall: number) => Math.floor(wall / DAY);

/**
 * The window a plan holds, in the zone: "Sat 08:00 to 12:00 UTC", or "Fri 20:00 to Sat 04:00 UTC"
 * across midnight. Today and the next 6 days are named by their weekday alone; any other day also
 * by its date, "Thu 24 Dec 08:00", as a weekday would name two days.
 */
export function spanOf(
  from: number,
  to: number,
  now: number,
  timeZone: string | undefined
): string {
  const today = dayNumber(wallClock(now, timeZone));
  const moment = (wall: number) => {
    const ahead = dayNumber(wall) - today;
    const day = (ahead >= 0 && ahead < 7 ? WEEKDAY : WEEKDAY_DATE).format(wall);
    return `${day.replace(',', '')} ${clockOfWall(wall)}`;
  };
  const start = wallClock(from, timeZone);
  const end = wallClock(to, timeZone);
  const last = dayNumber(start) === dayNumber(end) ? clockOfWall(end) : moment(end);
  return `${moment(start)} to ${last}${zoneSuffix(timeZone)}`;
}

/**
 * What the dialog says of a conflict: "None of them is a Slurm node.", or the node, the plan that
 * holds it, and its window from its drain, in the Times zone.
 */
export function conflictError(
  conflict: PlanConflict,
  plans: readonly Plan[],
  now: number,
  timeZone: string | undefined
): string {
  if (conflict.type === 'no-slurm') return NO_SLURM_NODE;
  const holder = plans.find((p) => p.id === conflict.plan);
  if (holder === undefined) return `${conflict.host} is in plan ${conflict.plan}.`;
  const span = spanOf(holder.drainAt, holder.endsAt, now, timeZone);
  return `${conflict.host} is in "${planName(holder)}" on ${span}.`;
}

/** "4 nodes, 4 Slurm nodes, 3 running jobs (alice, bob, carol and 2 more)". */
export function nodesLine(nodes: number, slurm: number, jobs: number, users: string[]): string {
  const parts = [nodeCount(nodes)];
  parts.push(slurm === 0 ? 'no Slurm node' : slurm === 1 ? '1 Slurm node' : `${slurm} Slurm nodes`);
  if (slurm > 0 && jobs === 0) parts.push('no running job');
  if (jobs > 0) {
    const rest = users.length - USERS_NAMED;
    const named = users.slice(0, USERS_NAMED).join(', ') + (rest > 0 ? ` and ${rest} more` : '');
    parts.push(`${jobs === 1 ? '1 running job' : `${jobs} running jobs`} (${named})`);
  }
  return parts.join(', ');
}
