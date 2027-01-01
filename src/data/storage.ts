// The file systems of the site, from the two expressions that it gives: how full each one is over the
// last 7 days, when it would be full, and the space left.
import type { Series } from './model';

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

/** What is asked: a point an hour, the last one now. */
export const STORAGE_RANGE_MS = 7 * DAY_MS;
export const STORAGE_STEP_MS = HOUR_MS;

/** One file system, its share used at each time it had one, the oldest first: never without a point. */
export interface FileSystem {
  /** Empty for the series that have no `mountpoint` label. */
  mountpoint: string;
  points: Series['points'];
}

/** What the site's expression gave for the 7 days that end at `end`. */
export interface StorageUse {
  end: number;
  fileSystems: FileSystem[];
}

/** The bytes left of each file system, by its mountpoint. */
export type StorageFree = ReadonlyMap<string, number>;

export interface FileSystemState extends FileSystem {
  /** The last share known, as a whole percentage: under it, never above. */
  percent: number;
  /** The time of its last hourly value, for one that has none now; null for the others. */
  silentSince: number | null;
  /** How long until it is full at the pace of the last 7 days; null where nobody can say. */
  fullInMs: number | null;
}

export type FillLevel = 'high' | 'full' | null;

/** Full in so little time, it needs somebody whatever its level. */
const SOON_MS = 7 * DAY_MS;
export const isFullSoon = ({ fullInMs }: FileSystemState): boolean =>
  fullInMs !== null && fullInMs <= SOON_MS;

/** The level of a percentage: what is written and its color go together. */
export const fillLevel = (percent: number): FillLevel =>
  percent >= FULL_PERCENT ? 'full' : percent >= HIGH_PERCENT ? 'high' : null;
export const HIGH_PERCENT = 80;
const FULL_PERCENT = 90;

/** A quota can be passed. Far above it, the expression gives something else, such as percentages. */
const SHARE_MAX = 2;

// 0.29 * 100 is a little under 29.
const percentOf = (share: number) => Math.floor(share * 100 + 1e-6);

/** The least that the last values must cover for a pace: a few hours say nothing of a week. */
const PACE_MIN_MS = DAY_MS;
/** Beyond, it says nothing. */
const FULL_WITHIN_MS = 182 * DAY_MS;

/** How much the share grows in a millisecond, by least squares; null without a day of hourly points. */
function paceOf(points: Series['points']): number | null {
  const first = points[0]!.t;
  if (points.length * STORAGE_STEP_MS < PACE_MIN_MS) return null;
  const mean = (of: (p: { t: number; v: number }) => number) =>
    points.reduce((sum, p) => sum + of(p), 0) / points.length;
  const t = mean((p) => p.t - first);
  const v = mean((p) => p.v);
  const spread = mean((p) => (p.t - first - t) ** 2);
  return mean((p) => (p.t - first - t) * (p.v - v)) / spread;
}

function fullInMs(points: Series['points']): number | null {
  const left = 1 - points.at(-1)!.v;
  if (left <= 0) return 0;
  const pace = paceOf(points);
  if (pace === null || pace <= 0) return null;
  const ms = left / pace;
  return ms < FULL_WITHIN_MS ? ms : null;
}

/** Each file system as the card shows it, the fullest first. */
export function fileSystemStates({ end, fileSystems }: StorageUse): FileSystemState[] {
  return fileSystems
    .map((fs) => {
      const last = fs.points.at(-1)!;
      const isSilent = last.t < end;
      return {
        ...fs,
        percent: percentOf(last.v),
        silentSince: isSilent ? last.t : null,
        fullInMs: isSilent ? null : fullInMs(fs.points),
      };
    })
    .sort(
      (a, b) => b.points.at(-1)!.v - a.points.at(-1)!.v || (a.mountpoint < b.mountpoint ? -1 : 1)
    );
}

/** The first file system whose last value cannot be a share, for an expression that gives none. */
export function notAShare({
  fileSystems,
}: StorageUse): { mountpoint: string; value: number } | null {
  for (const { mountpoint, points } of fileSystems) {
    const value = points.at(-1)!.v;
    if (value < 0 || value > SHARE_MAX) return { mountpoint, value };
  }
  return null;
}

/** "full in about 9 days", or "full" once it is. */
export function fullText(ms: number): string {
  if (ms <= 0) return 'full';
  const days = Math.round(ms / DAY_MS);
  if (days === 0) return 'full in less than a day';
  if (days < 60) return `full in about ${days} ${days === 1 ? 'day' : 'days'}`;
  return `full in about ${Math.round(days / 30.4)} months`;
}

/** Of those the card leaves out: how many, and what would worry somebody who does not see them. */
export function othersText(others: readonly FileSystemState[]): string {
  const silent = others.filter((fs) => fs.silentSince !== null).length;
  const high = others.filter((fs) => fs.silentSince === null && fillLevel(fs.percent) !== null);
  const soon = others.filter((fs) => fillLevel(fs.percent) === null && isFullSoon(fs)).length;
  const worries = [
    ...(high.length > 0 ? [`${high.length} from ${HIGH_PERCENT} %`] : []),
    ...(soon > 0 ? [`${soon} full within 7 days`] : []),
    ...(silent > 0 ? [`${silent} with no value`] : []),
  ];
  if (worries.length > 0) return `${others.length} more, ${worries.join(', ')}`;
  const fullest = Math.max(...others.map((fs) => fs.percent));
  return `${others.length} more below ${(Math.floor(fullest / 10) + 1) * 10} %`;
}

const UNITS = ['B', 'kB', 'MB', 'GB', 'TB', 'PB', 'EB'];

/** "2.5 PB", "378 TB": in powers of 1000, as disks are sold and as `df -H` counts. */
export function spaceText(bytes: number): string {
  let value = bytes;
  let unit = 0;
  // 999.6 would be written 1000.
  while (Math.round(value) >= 1000 && unit < UNITS.length - 1) {
    value /= 1000;
    unit += 1;
  }
  const text = unit > 0 && value < 9.95 ? value.toFixed(1).replace(/\.0$/, '') : value.toFixed(0);
  return `${text} ${UNITS[unit]}`;
}
