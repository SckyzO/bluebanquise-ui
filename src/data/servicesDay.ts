// The last 24 hours of the services, half an hour at a time: what Prometheus kept of `up`, and what
// the page knows of the present.
import type { SourceId } from './model';
import type { Service } from './services';

export const HALF_HOUR_MS = 30 * 60_000;
export const HALF_HOURS = 48;

/** The services that Prometheus can measure: nothing scrapes Operation nor the Slurm pack. */
export type MeasuredService = Exclude<SourceId, 'operation' | 'slurm'>;

/** The scrape job of each; null for none. */
export type ServiceJobs = Record<MeasuredService, string | null>;

/** The names of the reference configuration (lab/reference/), which has no job for Loki. */
export const DEFAULT_SERVICE_JOBS: ServiceJobs = {
  supervision: 'bluebanquise_supervision',
  alertmanager: 'alertmanager',
  prometheus: 'prometheus_master',
  loki: null,
};

/**
 * The 48 half hours that end at `end`, the oldest first, for each job that has a series: whether it
 * was up all along, and null for one with no sample.
 */
export interface JobsDay {
  end: number;
  up: ReadonlyMap<string, readonly (boolean | null)[]>;
}

export type HalfHour = 'up' | 'down' | 'unknown';

/** The job of a service; null for one that nothing measures. */
export const jobOf = (id: SourceId, jobs: ServiceJobs): string | null =>
  id === 'operation' || id === 'slurm' ? null : jobs[id];

/** How many half hours went by since an answer. */
const lateBy = ({ end }: JobsDay, now: number) =>
  Math.max(0, Math.round((now - end) / HALF_HOUR_MS));

/** Whether nothing of an answer is of the last 24 hours any more. */
export const isOver = (day: JobsDay, now: number): boolean => lateBy(day, now) >= HALF_HOURS;

/**
 * The half hours of a service up to `now`, the oldest first; null when nothing measures it. `day` may
 * be an answer of some time ago, kept while Prometheus is silent: what is not in it is known only of
 * a service that is down.
 */
export function halfHoursOf(
  { id, state, since }: Pick<Service, 'id' | 'state' | 'since'>,
  jobs: ServiceJobs,
  day: JobsDay,
  now: number
): HalfHour[] | null {
  const { up } = day;
  const job = jobOf(id, jobs);
  const own = job === null ? undefined : up.get(job);
  if (own === undefined || isOver(day, now)) return null;
  const late = lateBy(day, now);
  const all = [...up.values()];
  const isEmpty = (i: number) => all.every((marks) => marks[i] === null);
  // Before the first sample, Prometheus may not have been there yet, or keeps less than a day.
  const first = own.findIndex((_, i) => !isEmpty(i));
  const answered = own.map((isUp, i): HalfHour => {
    if (isUp !== null) return isUp ? 'up' : 'down';
    // It scrapes itself: no job has a sample of a time when it was stopped.
    return id === 'prometheus' && i > first && isEmpty(i) ? 'down' : 'unknown';
  });
  const isDown = state === 'down';
  const after = Array.from({ length: late }, (_, i): HalfHour => {
    const to = now - (late - 1 - i) * HALF_HOUR_MS;
    return isDown && since !== null && since < to ? 'down' : 'unknown';
  });
  const marks = [...answered, ...after].slice(-HALF_HOURS);
  if (isDown) marks[HALF_HOURS - 1] = 'down';
  return marks;
}

/** What the marks say, for who does not see them. */
export function halfHoursText(marks: readonly HalfHour[]): string {
  const count = (kind: HalfHour) => marks.filter((mark) => mark === kind).length;
  const [down, unknown] = [count('down'), count('unknown')];
  if (unknown === marks.length) return 'Not known in the last 24 hours';
  if (down > 0) {
    const rest = unknown > 0 ? `, not known in ${unknown}` : '';
    return `Down in ${down} of the last ${marks.length} half hours${rest}`;
  }
  return unknown > 0
    ? `Up in the last 24 hours, not known in ${unknown} of the ${marks.length} half hours`
    : 'Up for the last 24 hours';
}
