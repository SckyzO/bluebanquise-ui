/**
 * How far back a series goes, from its first point to its last: `30 s ago`, `7 min ago`,
 * `6 h ago`, `7 days ago`. Minutes up to 2 h, hours up to 2 days.
 */
export function windowLabel(points: { t: number }[]): string | null {
  const first = points[0];
  const last = points.at(-1);
  if (first === undefined || last === undefined || first === last) return null;
  const seconds = Math.round((last.t - first.t) / 1000);
  if (seconds < 60) return `${seconds} s ago`;
  if (seconds < 7200) return `${Math.round(seconds / 60)} min ago`;
  if (seconds < 172_800) return `${Math.round(seconds / 3600)} h ago`;
  return `${Math.round(seconds / 86_400)} days ago`;
}
