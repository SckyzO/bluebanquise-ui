// How long ago something happened: short for the rows and tiles, in whole words for a sentence.
import { HOUR } from './validate';

const MINUTE = 60_000;
const DAY = 24 * HOUR;

/** How long since a time: "12 min", "3 h", then "2 d" from 48 hours on. */
export function durationText(since: number, now: number): string {
  const minutes = Math.max(0, Math.floor((now - since) / MINUTE));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  return hours < 48 ? `${hours} h` : `${Math.floor(hours / 24)} d`;
}

/** The same, in seconds under a minute: "26 s", "12 min". */
export function shortAge(since: number, now: number): string {
  const seconds = Math.max(1, Math.floor((now - since) / 1000));
  return seconds < 60 ? `${seconds} s` : durationText(since, now);
}

/** The same in whole words, from one second on: "40 seconds", "1 minute", "3 hours", then "2 days". */
export function durationWords(since: number, now: number): string {
  const seconds = Math.max(1, Math.floor((now - since) / 1000));
  const words = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'}`;
  if (seconds < 60) return words(seconds, 'second');
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return words(minutes, 'minute');
  const hours = Math.floor(minutes / 60);
  return hours < 48 ? words(hours, 'hour') : words(Math.floor(hours / 24), 'day');
}

/** "<1 min", "41 min", "3 h", "2 h 06", "1 d 3 h": rounded down, as an age is. */
export function formatDuration(ms: number): string {
  // Below a minute, a clock a little ahead of the signal's source included.
  if (ms < MINUTE) return '<1 min';
  if (ms < HOUR) return `${Math.floor(ms / MINUTE)} min`;
  if (ms < DAY) {
    const h = Math.floor(ms / HOUR);
    const min = Math.floor((ms % HOUR) / MINUTE);
    return min === 0 ? `${h} h` : `${h} h ${String(min).padStart(2, '0')}`;
  }
  const d = Math.floor(ms / DAY);
  const h = Math.floor((ms % DAY) / HOUR);
  return h === 0 ? `${d} d` : `${d} d ${h} h`;
}
