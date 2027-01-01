import { BellRing, Cpu, Flame, HeartPulse, Power, ScrollText, type LucideIcon } from 'lucide-react';
import { shortAge } from '../../data/age';
import type { Snapshot, SourceId } from '../../data/model';
import type { Service } from '../../data/services';
import {
  halfHoursOf,
  halfHoursText,
  jobOf,
  type HalfHour,
  type JobsDay,
  type ServiceJobs,
} from '../../data/servicesDay';
import { serviceNote } from './serviceNote';
import { overallOf, STATE_INK } from './servicesState';

const ICONS: Record<SourceId, LucideIcon> = {
  supervision: HeartPulse,
  operation: Power,
  slurm: Cpu,
  alertmanager: BellRing,
  prometheus: Flame,
  loki: ScrollText,
};

const MARK_COLORS: Record<HalfHour, string> = {
  up: 'bg-green-500/80',
  down: 'bg-red-500',
  unknown: 'bg-gray-300 dark:bg-gray-600',
};

function Marks({ marks }: { marks: HalfHour[] }) {
  return (
    <span
      role="img"
      aria-label={halfHoursText(marks)}
      title="Half an hour a mark: red when it was down for a part of it, gray when nobody knows"
      className="flex h-4 w-full gap-px"
    >
      {marks.map((mark, i) => (
        <span key={i} className={`min-w-0 flex-1 rounded-[1px] ${MARK_COLORS[mark]}`} />
      ))}
    </span>
  );
}

function ageOf({ state, since }: Service, now: number): string {
  if (since === null) return state === 'down' ? 'down' : 'no data yet';
  const age = shortAge(since, now);
  // One that is waiting has answered before: nobody knows of it since.
  if (state === 'waiting') return `OK ${age} ago`;
  return state === 'ok' ? `${age} ago` : `${state}, ${age}`;
}

const silence = ({ onlyErrors }: { onlyErrors: boolean }) =>
  onlyErrors ? 'gives only errors' : 'does not answer';

/** Why the services that are measured have no marks; null while the first answer is awaited. */
function whyNoDay(services: Service[], { bbui }: Snapshot, error: string | null): string | null {
  if (bbui !== null) return `No history while BBUI ${silence(bbui)}`;
  if (services.some(({ id, state }) => id === 'prometheus' && state === 'down')) {
    return 'No history while Prometheus does not answer';
  }
  return error === null ? null : `No history: ${error}`;
}

/** The services with their last 24 hours, in the window that their word opens. */
export function ServicesDay({
  services,
  absent,
  snapshot,
  jobs,
  day,
  error,
}: {
  services: Service[];
  /** The ones that are not counted, and why. */
  absent: { id: SourceId; name: string; why: string }[];
  snapshot: Snapshot;
  jobs: ServiceJobs;
  /** What Prometheus kept of them; null for no answer, and `error` says why when it refused. */
  day: JobsDay | null;
  error: string | null;
}) {
  const { bbui, now, reads } = snapshot;
  const { state, short } = overallOf(services, bbui !== null);
  const isMeasured = ({ id }: Service) => jobOf(id, jobs) !== null;
  const noDay = whyNoDay(services, snapshot, error) ?? 'Reading the history';
  const lines = services.map((service) => {
    const marks = day === null ? null : halfHoursOf(service, jobs, day, now);
    const isAwaited = day === null && isMeasured(service);
    return { service, marks, none: isAwaited ? noDay : 'No history: nothing measures it' };
  });
  return (
    <div className="flex flex-col gap-3">
      <p className="flex items-baseline justify-between gap-3">
        <strong className="text-sm">Services, the last 24 hours</strong>
        <span
          className={`text-xs ${state === 'ok' ? 'text-(--color-text-secondary)' : STATE_INK[state]}`}
        >
          {short}
        </span>
      </p>
      {bbui !== null && (
        <p className="text-xs text-(--color-text-secondary)">
          BBUI {silence(bbui)}, so it cannot say how they are.
        </p>
      )}
      <ul aria-label="Services" className="flex flex-col gap-2.5 sm:gap-2">
        {lines.map(({ service, marks, none }) => {
          const Icon = ICONS[service.id];
          const isWell = service.state === 'ok' || service.state === 'waiting';
          const ink = isWell
            ? 'text-(--color-text-secondary)'
            : `font-medium ${STATE_INK[service.state]}`;
          const note = serviceNote(service, reads);
          return (
            // On a phone the marks go under the name.
            <li
              key={service.name}
              className="grid grid-cols-[1rem_1fr_auto] items-center gap-x-2.5 gap-y-1 text-sm sm:grid-cols-[1rem_6.5rem_minmax(0,1fr)_5.5rem]"
            >
              <Icon aria-hidden className={`size-4 ${STATE_INK[service.state]}`} />
              <span className="font-medium">{service.name}</span>
              <span className={`text-end text-xs whitespace-nowrap tabular-nums sm:order-1 ${ink}`}>
                {service.state === 'ok' && <span className="sr-only">OK, </span>}
                {ageOf(service, now)}
              </span>
              <span className="col-span-2 col-start-2 min-w-0 text-xs text-(--color-text-muted) sm:col-span-1 sm:col-start-auto">
                {marks === null ? none : <Marks marks={marks} />}
              </span>
              {note !== null && (
                <span className="order-2 col-span-2 col-start-2 text-xs text-(--color-text-secondary) sm:col-span-3">
                  {note}
                </span>
              )}
            </li>
          );
        })}
        {absent.map(({ id, name, why }) => {
          const Icon = ICONS[id];
          return (
            <li key={id} className="flex items-center gap-2.5 text-sm text-(--color-text-muted)">
              <Icon aria-hidden className="size-4 shrink-0" />
              <span>{name}</span>
              <span className="text-xs">{why}</span>
            </li>
          );
        })}
      </ul>
      {lines.some(({ marks }) => marks !== null) && (
        <p className="flex justify-between ps-6.5 text-[11px] text-(--color-text-muted) sm:ps-35 sm:pe-24.5">
          <span>24 hours ago</span>
          <span>now</span>
        </p>
      )}
    </div>
  );
}
