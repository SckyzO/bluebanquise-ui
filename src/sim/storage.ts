// The file systems of the demo, as the login nodes would measure them. Their use follows the time
// alone: reading it never draws from `w.rand`.
import type { ClusterSize } from './site';
import type { World } from './world';

const DAY_MS = 86_400_000;
const TB = 1e12;

interface SimFileSystem {
  mountpoint: string;
  size: number;
  /** The share used when the run starts. */
  used: number;
  /** How much of it fills in a day. */
  perDay: number;
}

const HOME: SimFileSystem = { mountpoint: '/home', size: 480 * TB, used: 0.62, perDay: 0 };
const MEDIUM: SimFileSystem[] = [
  // Full in about 9 days, and in about 5 months.
  { mountpoint: '/scratch', size: 4200 * TB, used: 0.91, perDay: 0.01 },
  { mountpoint: '/archive', size: 9600 * TB, used: 0.74, perDay: 0.0017 },
  HOME,
  { mountpoint: '/software', size: 40 * TB, used: 0.38, perDay: 0 },
];
const FILE_SYSTEMS: Record<ClusterSize, SimFileSystem[]> = {
  small: [HOME],
  medium: MEDIUM,
  large: [
    ...MEDIUM,
    { mountpoint: '/project', size: 2400 * TB, used: 0.67, perDay: 0 },
    { mountpoint: '/data', size: 1800 * TB, used: 0.55, perDay: 0 },
    { mountpoint: '/work', size: 1200 * TB, used: 0.49, perDay: 0 },
    { mountpoint: '/models', size: 600 * TB, used: 0.44, perDay: 0 },
    { mountpoint: '/backup', size: 3000 * TB, used: 0.31, perDay: 0 },
  ],
};

/** The bytes used of a file system at `t`: a little more by day, and never quite full. */
function usedAt(w: World, { size, used, perDay }: SimFileSystem, t: number): number {
  const days = (t - w.runStart) / DAY_MS;
  const share = used + perDay * days + 0.002 * Math.sin(2 * Math.PI * days);
  return size * Math.min(0.995, share);
}

/** Each file system of the cluster at `t`, in bytes. */
export const storageAt = (w: World, t: number) =>
  FILE_SYSTEMS[w.site.size].map((fs) => ({
    mountpoint: fs.mountpoint,
    size: fs.size,
    free: fs.size - usedAt(w, fs, t),
  }));
