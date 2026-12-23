// How long ago something happened: short for the rows and tiles, in whole words for a sentence.

/** How long since a time: "12 min", "3 h", then "2 d" from 48 hours on. */
export function durationText(since: number, now: number): string {
  const minutes = Math.max(0, Math.floor((now - since) / 60_000));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  return hours < 48 ? `${hours} h` : `${Math.floor(hours / 24)} d`;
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
