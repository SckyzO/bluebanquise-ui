import {
  ActivityFeed,
  Badge,
  EmptyState,
  Link,
  RelativeTime,
  type Intent,
} from '@sckyzo/cosmos-react';
import {
  Bell,
  CircleCheck,
  CircleX,
  History,
  ShieldCheck,
  Wrench,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import { useMemo, type ReactElement } from 'react';
import type { ClusterEvent, SourceId } from '../data/model';
import { fold } from '../data/nodeset';
import { groupEvents, type GroupedEvent } from './groupEvents';

type Look = {
  icon: LucideIcon;
  intent: Extract<Intent, 'neutral' | 'info' | 'success' | 'warning' | 'danger'>;
};

// The timeline of the host page draws events with these looks too.
// eslint-disable-next-line react-refresh/only-export-components
export const EVENT_LOOKS: Record<ClusterEvent['kind'], Look> = {
  Error: { icon: CircleX, intent: 'danger' },
  Action: { icon: Zap, intent: 'warning' },
  Acknowledge: { icon: CircleCheck, intent: 'success' },
  MaintenanceStart: { icon: Wrench, intent: 'info' },
  MaintenanceEnd: { icon: Wrench, intent: 'success' },
  Firing: { icon: Bell, intent: 'danger' },
  Resolved: { icon: CircleCheck, intent: 'success' },
  AUDIT: { icon: ShieldCheck, intent: 'neutral' },
};

const SOURCES: Record<SourceId, string> = {
  supervision: 'Supervision',
  operation: 'Operation',
  slurm: 'Slurm',
  alertmanager: 'Alertmanager',
  prometheus: 'Prometheus',
  loki: 'Loki',
};

// The packs and Alertmanager are named by their source; a person is named after it.
const AUTOMATIC = new Set(['alertmanager', 'supervision']);

// The raw events are grouped first, then cut: a mass event is one row, not thirty.
const RAW_EVENTS = 120;
const ROWS = 30;

// A function, not a component: `ActivityFeed` marks its last direct child, so the row must be the
// `ActivityFeed.Item` itself.
function eventRow(ev: GroupedEvent, now: number, hostLinks: boolean): ReactElement {
  const { icon, intent } = EVENT_LOOKS[ev.kind];
  const many = ev.hosts.length > 1;
  const who = `${SOURCES[ev.src]}${AUTOMATIC.has(ev.user) ? '' : ` by ${ev.user}`}`;
  const kind = ev.kind.replace(/([a-z])([A-Z])/g, '$1 $2');
  // The text names the first host: for a group, it names the node set of the group instead, so the
  // sentence stays whole ("BMC of c[001-003] does not answer"); the badge counts the hosts.
  const text = many && ev.host !== null ? ev.text.replaceAll(ev.host, fold(ev.hosts)) : ev.text;
  return (
    <ActivityFeed.Item
      key={ev.id}
      icon={icon}
      intent={intent}
      timestamp={<RelativeTime value={ev.ts} now={now} />}
    >
      <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
        <span className="font-medium">{ev.kind === 'AUDIT' ? 'Audit line' : kind}</span>
        {ev.hosts.length > 0 &&
          (hostLinks && !many ? (
            <Link href={`/hosts/${ev.hosts[0]}`} className="font-mono text-sm">
              {ev.hosts[0]}
            </Link>
          ) : (
            <span className="font-mono text-sm">{fold(ev.hosts)}</span>
          ))}
        {many && <Badge size="sm">{ev.hosts.length} hosts</Badge>}{' '}
        <span className="text-xs text-(--color-text-secondary)">{who}</span>
      </span>
      <span className="line-clamp-2 text-xs break-words text-(--color-text-secondary)" title={text}>
        {text}
      </span>
    </ActivityFeed.Item>
  );
}

/** The events of the packs and the audit trail, newest first. `label` names the feed. */
export function Feed({
  events,
  now,
  label = 'Activity',
  hostLinks = false,
  empty = 'The packs and the audit trail write their events here.',
}: {
  events: ClusterEvent[];
  now: number;
  label?: string;
  /** Names a single host as a link to its page: for an operator, where the feed is not that host's own. */
  hostLinks?: boolean;
  /** The sentence that says why there is no event. */
  empty?: string;
}) {
  const rows = useMemo(() => groupEvents(events.slice(0, RAW_EVENTS)).slice(0, ROWS), [events]);
  if (rows.length === 0) {
    return <EmptyState compact icon={History} title="No event yet" description={empty} />;
  }
  return (
    <ActivityFeed aria-label={label}>{rows.map((ev) => eventRow(ev, now, hostLinks))}</ActivityFeed>
  );
}
