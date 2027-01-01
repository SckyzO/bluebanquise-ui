import { Popover } from '@sckyzo/cosmos-react';
import { CircleCheck, CircleDashed, CircleX, TriangleAlert, type LucideIcon } from 'lucide-react';
import { useContext } from 'react';
import { LoginBlockedContext, LoginRefusedContext } from '../../app/role';
import { useReader } from '../../app/useReader';
import { shortAge } from '../../data/age';
import type { SourceId } from '../../data/model';
import { absenceOf, servicesOf, type Service, type ServiceState } from '../../data/services';
import { selectSnapshot, useSnapshot } from '../../data/source';
import { SOURCE_NAMES } from '../../data/sourceNames';
import { serviceNote } from './serviceNote';

/** What each one is for. */
const GIVES: Record<SourceId, string> = {
  supervision: 'Checks and maintenances',
  operation: 'Power, BMC, consoles',
  slurm: 'Node states and jobs',
  alertmanager: 'Firing alerts, silences',
  prometheus: 'Charts, alert rules',
  loki: 'Logs, what happened',
};

const MARKS: Record<ServiceState, { icon: LucideIcon; ink: string }> = {
  ok: { icon: CircleCheck, ink: 'text-green-600 dark:text-green-400' },
  old: { icon: TriangleAlert, ink: 'text-amber-700 dark:text-amber-400' },
  down: { icon: CircleX, ink: 'text-red-600 dark:text-red-400' },
  waiting: { icon: CircleDashed, ink: 'text-(--color-text-muted)' },
};

/** The words beside it say the same. */
function Mark({ state }: { state: ServiceState }) {
  const { icon: Icon, ink } = MARKS[state];
  return <Icon aria-hidden className={`size-4 shrink-0 ${ink}`} />;
}

/** The state that the word has the mark of, and the word. */
function wordOf(services: Service[], isBbuiOut: boolean): { state: ServiceState; word: string } {
  if (isBbuiOut) return { state: 'waiting', word: 'Services not known' };
  const has = (state: ServiceState) => services.some((service) => service.state === state);
  const all = services.length;
  const well = services.filter(({ state }) => state === 'ok').length;
  if (well === all) return { state: 'ok', word: `${all} services OK` };
  // The banner has these at once, whatever else is awaited.
  if (has('down') || has('old')) {
    return { state: has('down') ? 'down' : 'old', word: `${well} of ${all} services OK` };
  }
  return { state: 'waiting', word: 'Checking the services' };
}

function ageOf({ state, since }: Service, now: number): string {
  if (since === null) return state === 'down' ? 'down' : 'no data yet';
  const age = shortAge(since, now);
  // One that is waiting has answered before: nobody knows of it since.
  if (state === 'waiting') return `OK ${age} ago`;
  return state === 'ok' ? `${age} ago` : `${state}, ${age}`;
}

// What each is for goes under its name on a phone.
const ROW =
  'grid grid-cols-[1.25rem_1fr_auto] items-center gap-x-2 py-1 sm:grid-cols-[1.25rem_7rem_1fr_auto]';

/**
 * Whether the services of the site answer, with fresh data, in one word. A click gives the list.
 * Nothing while the login is refused or blocked: every read fails then, and no service is at fault.
 */
export function ServicesLine() {
  const refused = useContext(LoginRefusedContext);
  const blocked = useContext(LoginBlockedContext);
  const reader = useReader();
  const snapshot = useSnapshot(selectSnapshot);
  if (refused || blocked !== null) return null;
  const services = servicesOf(snapshot, reader);
  const { bbui } = snapshot;
  const { state, word } = wordOf(services, bbui !== null);
  const absent = SOURCE_NAMES.flatMap(({ id, name }) => {
    const why = absenceOf(id, snapshot, reader);
    return why === null ? [] : [{ id, name, why }];
  });
  return (
    <Popover>
      <Popover.Trigger className="focus-visible:focus-indicator inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2 text-xs whitespace-nowrap text-(--color-text-secondary) hover:bg-(--color-bg-panel)">
        <Mark state={state} />
        {word}
      </Popover.Trigger>
      <Popover.Content
        align="end"
        aria-label="Services"
        width="w-[min(440px,calc(100vw-2rem))]"
        padding="p-4"
      >
        {bbui !== null && (
          <p className="mb-2.5 text-xs text-(--color-text-secondary)">
            BBUI {bbui.onlyErrors ? 'gives only errors' : 'does not answer'}, so it cannot say how
            they are.
          </p>
        )}
        <ul aria-label="Services" className="flex flex-col gap-0.5 text-sm">
          {services.map((service) => {
            const isWell = service.state === 'ok' || service.state === 'waiting';
            const ink = isWell
              ? 'text-(--color-text-secondary)'
              : `font-medium ${MARKS[service.state].ink}`;
            const note = serviceNote(service, snapshot.reads);
            return (
              <li key={service.id} className={ROW}>
                <Mark state={service.state} />
                <span className="font-medium">{service.name}</span>
                <span className="text-xs text-(--color-text-secondary) max-sm:order-1 max-sm:col-[2/-1]">
                  {GIVES[service.id]}
                </span>
                <span className={`text-xs tabular-nums ${ink}`}>
                  {service.state === 'ok' && <span className="sr-only">OK, </span>}
                  {ageOf(service, snapshot.now)}
                </span>
                {note !== null && (
                  <span className="order-2 col-[2/-1] mt-0.5 text-xs text-(--color-text-muted)">
                    {note}
                  </span>
                )}
              </li>
            );
          })}
          {absent.map(({ id, name, why }) => (
            <li key={id} className={`${ROW} text-(--color-text-muted)`}>
              <CircleDashed aria-hidden className="size-4" />
              <span className="font-medium">{name}</span>
              <span className="text-xs max-sm:col-[2/-1] sm:col-span-2">{why}</span>
            </li>
          ))}
        </ul>
      </Popover.Content>
    </Popover>
  );
}
