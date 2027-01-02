import { Popover } from '@sckyzo/cosmos-react';
import { CircleCheck, CircleDashed, CircleX, TriangleAlert, type LucideIcon } from 'lucide-react';
import { useContext, useState } from 'react';
import { LoginBlockedContext, LoginRefusedContext, useRole } from '../../app/role';
import { useReader } from '../../app/useReader';
import { useWindow } from '../../components/table/widths';
import { useConfig } from '../../config';
import { readNodeset } from '../../data/nodeset';
import { absenceOf, servicesOf, type ServiceState } from '../../data/services';
import { selectSnapshot, useSnapshot } from '../../data/source';
import { SOURCE_NAMES } from '../../data/sourceNames';
import { HostServices } from './HostServices';
import { ServicesDay } from './ServicesDay';
import { overallOf, STATE_INK } from './servicesState';
import { useServicesDay } from './useServicesDay';

const STATE_ICONS: Record<ServiceState, LucideIcon> = {
  ok: CircleCheck,
  old: TriangleAlert,
  down: CircleX,
  waiting: CircleDashed,
};

/** The hosts that the site names; the configuration refuses what is no node set. */
function hostsIn(nodeset: string | null): string[] {
  const read = nodeset === null ? null : readNodeset(nodeset);
  return read === null || 'error' in read ? [] : read.hosts;
}

function Services() {
  const reader = useReader();
  const snapshot = useSnapshot(selectSnapshot);
  const { canRead } = useRole();
  const { phone } = useWindow();
  const { serviceJobs, serviceHosts } = useConfig().overview;
  const [isOpen, setIsOpen] = useState(false);
  const services = servicesOf(snapshot, reader);
  const { day, error } = useServicesDay(services, serviceJobs, isOpen, snapshot.now);
  const { state, word } = overallOf(services, snapshot.bbui !== null);
  const Icon = STATE_ICONS[state];
  const absent = SOURCE_NAMES.flatMap(({ id, name }) => {
    const why = absenceOf(id, snapshot, reader);
    return why === null ? [] : [{ id, name, why }];
  });
  const hosts = canRead ? hostsIn(serviceHosts) : [];
  const supervision = services.find(({ id }) => id === 'supervision');
  return (
    <Popover open={isOpen} onOpenChange={setIsOpen}>
      <Popover.Trigger className="focus-visible:focus-indicator h-ctrl-36 inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2 text-sm whitespace-nowrap text-(--color-text-secondary) hover:bg-(--color-bg-panel) max-sm:text-xs">
        <Icon aria-hidden className={`size-4 shrink-0 ${STATE_INK[state]}`} />
        {word}
      </Popover.Trigger>
      <Popover.Content
        // A phone has no room for it before the end of the word.
        align={phone ? 'center' : 'end'}
        aria-label="Services"
        width="w-[min(600px,calc(100vw-2rem))]"
        padding="p-4"
      >
        <ServicesDay
          services={services}
          absent={absent}
          snapshot={snapshot}
          jobs={serviceJobs}
          day={day}
          error={error}
        />
        {hosts.length > 0 && (
          <HostServices hosts={hosts} snapshot={snapshot} supervision={supervision?.state} />
        )}
      </Popover.Content>
    </Popover>
  );
}

/**
 * Whether the services of the site answer, with fresh data, in one word. A click gives the list, with
 * their last 24 hours.
 * Nothing while the login is refused or blocked: every read fails then, and no service is at fault.
 */
export function ServicesLine() {
  const refused = useContext(LoginRefusedContext);
  const blocked = useContext(LoginBlockedContext);
  return refused || blocked !== null ? null : <Services />;
}
