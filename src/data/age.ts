// One pure formatter for how long ago something happened, shared by the host page's rows and tiles.

/** How long since a time: "12 min", "3 h", then "2 d" from 48 hours on. */
export function durationText(since: number, now: number): string {
  const minutes = Math.max(0, Math.floor((now - since) / 60_000));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  return hours < 48 ? `${hours} h` : `${Math.floor(hours / 24)} d`;
}
