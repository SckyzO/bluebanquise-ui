import { formatWhen } from './time';

/** While BBUI checks no login from this address, after too many that failed. */
export type Blockage = {
  /** Such as `Too many failed logins from 192.0.2.10`. */
  reason: string;
  /** When it ends, on the browser's clock. */
  until: number;
};

/**
 * From BBUI's sentence and the seconds of its `Retry-After`. The seconds that the sentence gives too
 * are for whoever reads it as it comes: on a page that stays, they would be wrong at once.
 */
export function blockageOf(sentence: string, seconds: number): Blockage {
  const reason = sentence.replace(/, try again in \d+ seconds$/, '');
  return { reason, until: Date.now() + seconds * 1000 };
}

// BBUI rounds the seconds of a block up, and its answer takes time: the same end moves a little.
const SAME_END_MS = 2_000;

/** A block told again: `before` as long as it is the same one, so that its time stays as it was. */
export function steady(before: Blockage | null, next: Blockage): Blockage {
  const same = before?.reason === next.reason && Math.abs(next.until - before.until) <= SAME_END_MS;
  return same ? before : next;
}

const MINUTE_MS = 60_000;

/** What the page says of it. The minute is the one that begins at its end, or just after it. */
export function blockageText({ reason, until }: Blockage, timeZone: string | undefined) {
  const at = formatWhen(Math.ceil(until / MINUTE_MS) * MINUTE_MS, Date.now(), timeZone);
  return { title: `${reason}.`, hint: `BBUI tries again by itself at ${at}.` };
}
