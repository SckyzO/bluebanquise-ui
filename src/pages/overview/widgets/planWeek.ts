// Where each plan is on the seven days of "Maintenances".
import type { Plan } from '../../../data/model';
import { wallClock } from '../../../data/day';

const DAY = 86_400_000;
const DAYS = 7;
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
/** The share of the week in which the name of a plan can be read. */
const ROOM = 0.45;
const LEAST_ROOM = 0.3;

export interface PlanBar {
  plan: Plan;
  /** Shares of the week, from 0 to 1. What is before today or after the seventh day is cut. */
  left: number;
  width: number;
  /** Where its name goes: on the bar when neither side has room. */
  side: 'after' | 'before' | 'on';
}

interface PlanWeek {
  /** "Fri 11", from today. */
  days: string[];
  now: number;
  /** In the order of `plans`, without those that start after the seventh day. */
  bars: PlanBar[];
}

function sideOf(before: number, after: number): PlanBar['side'] {
  if (after >= ROOM) return 'after';
  if (Math.max(before, after) < LEAST_ROOM) return 'on';
  return before > after ? 'before' : 'after';
}

/**
 * The seven days from today in `timeZone`. They are all as wide, and a plan is placed by the clock
 * on the wall: a day of 23 or 25 hours moves nothing out of its column.
 */
export function planWeek(
  plans: readonly Plan[],
  now: number,
  timeZone: string | undefined
): PlanWeek {
  const wallNow = wallClock(now, timeZone);
  const start = Math.floor(wallNow / DAY) * DAY;
  const shareOf = (wall: number) => (wall - start) / (DAYS * DAY);
  const at = (t: number) => shareOf(wallClock(t, timeZone));
  return {
    days: Array.from({ length: DAYS }, (_, i) => {
      const day = new Date(start + i * DAY);
      return `${WEEKDAYS[day.getUTCDay()]!} ${day.getUTCDate()}`;
    }),
    now: shareOf(wallNow),
    bars: plans
      .filter((plan) => at(plan.startsAt) < 1)
      .map((plan) => {
        const left = Math.max(0, at(plan.startsAt));
        // One that still runs past its end is not over.
        const end = plan.state === 'running' ? Math.max(plan.endsAt, now) : plan.endsAt;
        const right = Math.min(1, Math.max(left, at(end)));
        return { plan, left, width: right - left, side: sideOf(left, 1 - right) };
      }),
  };
}
