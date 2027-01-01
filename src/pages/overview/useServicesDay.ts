import { useState } from 'react';
import { useRun } from '../../app/directorContext';
import { isOver, jobOf, type JobsDay, type ServiceJobs } from '../../data/servicesDay';
import type { Service } from '../../data/services';
import { useSource } from '../../data/source';
import { usePolledQuery } from '../../data/usePolledQuery';

const DAY_MS = 24 * 3_600_000;
/** The last half hour goes on: each minute it is another one. */
const REFRESH_MS = 60_000;

/**
 * What Prometheus kept of the services over the last 24 hours, asked while `isOpen` and never
 * before. `day` is null before the first answer. It outlives the window: one opened again while
 * Prometheus is down has the marks it had.
 */
export function useServicesDay(
  services: Service[],
  jobs: ServiceJobs,
  isOpen: boolean,
  now: number
): { day: JobsDay | null; error: string | null } {
  const source = useSource();
  const run = useRun();
  const names = [...new Set(services.flatMap(({ id }) => jobOf(id, jobs) ?? []))];
  const key = JSON.stringify(names);
  const { value, error } = usePolledQuery(
    isOpen && names.length > 0 ? `servicesDay/${key}` : null,
    DAY_MS,
    false,
    null,
    ({ end, signal }) => source.queryServicesDay({ jobs: names, end, signal }),
    () => null,
    REFRESH_MS
  );
  const [kept, setKept] = useState<{ key: string; run: number; day: JobsDay } | null>(null);
  if (value !== null && value !== kept?.day) setKept({ key, run, day: value });
  const isOurs = kept !== null && kept.key === key && kept.run === run && !isOver(kept.day, now);
  return { day: isOurs ? kept.day : null, error };
}
