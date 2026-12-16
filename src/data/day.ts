// Midnight in a time zone: where "today" starts for the board's Back today, as phase 2's client
// sends it with `?today=`.

const DAY = 86_400_000;

// Building a formatter costs far more than using one: keep one per zone. `undefined`, the
// browser's zone, has a key of its own.
const walls = new Map<string, Intl.DateTimeFormat>();
const LOCAL_KEY = '\0local';

/** The wall clock of `t` in the zone, read as if it were UTC: its offset is the zone's. */
export function wallClock(t: number, timeZone: string | undefined): number {
  const key = timeZone ?? LOCAL_KEY;
  let wall = walls.get(key);
  if (wall === undefined) {
    wall = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    });
    walls.set(key, wall);
  }
  const part: Record<string, number> = {};
  for (const p of wall.formatToParts(t)) part[p.type] = Number(p.value);
  const ms = ((t % 1000) + 1000) % 1000;
  return Date.UTC(part.year, part.month - 1, part.day, part.hour, part.minute, part.second, ms);
}

/**
 * The time whose wall clock in the zone is `wall` (a wall clock read as if it were UTC): what
 * `wallClock` undoes. A wall clock keeps the offset of its own day across a change of daylight
 * saving time; one in the hour the zone skips lands an hour off.
 */
export function fromWallClock(wall: number, timeZone: string | undefined): number {
  // Back from the wall clock by the zone's offset there, then by the change of offset in between.
  const guess = wall - (wallClock(wall, timeZone) - wall);
  return guess + (wall - wallClock(guess, timeZone));
}

/**
 * Midnight of the day of `t` in the zone (`undefined`: the browser's own), in ms since 1970. Across
 * a change of daylight saving time the day is 23 or 25 hours long: midnight keeps the offset it had.
 */
export function startOfDay(t: number, timeZone: string | undefined): number {
  const wall = wallClock(t, timeZone);
  const midnight = wall - (((wall % DAY) + DAY) % DAY);
  // Back from `t` by the time since midnight on the wall, then by the change of offset in between.
  const guess = t - (wall - midnight);
  return guess + (midnight - wallClock(guess, timeZone));
}
