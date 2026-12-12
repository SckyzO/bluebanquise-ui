/** How far back a series goes, from its first point to its last: `7 min ago`, `30 s ago`. */
export function windowLabel(points: { t: number }[]): string | null {
  const first = points[0];
  const last = points.at(-1);
  if (first === undefined || last === undefined || first === last) return null;
  const seconds = Math.round((last.t - first.t) / 1000);
  return seconds < 60 ? `${seconds} s ago` : `${Math.round(seconds / 60)} min ago`;
}
