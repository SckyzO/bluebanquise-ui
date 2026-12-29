import { ActivityFeed, Badge, EmptyState, Link, RelativeTime } from '@sckyzo/cosmos-react';
import { History } from 'lucide-react';
import { useMemo, type ReactElement } from 'react';
import type { ClusterEvent, SourceId } from '../data/model';
import { fold } from '../data/nodeset';
import { EVENT_LOOKS, kindLabel } from './eventLooks';
import { NoDataYet } from './NoDataYet';
import { groupEvents, type GroupedEvent } from '../data/groupEvents';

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
function eventRow(ev: GroupedEvent, now: number): ReactElement {
  const { icon, intent } = EVENT_LOOKS[ev.kind];
  const many = ev.hosts.length > 1;
  // A scattered set can be very long, here and in the text of a group: both break anywhere.
  const set = fold(ev.hosts);
  const who = `${SOURCES[ev.src]}${AUTOMATIC.has(ev.user) ? '' : ` by ${ev.user}`}`;
  // The text names the first host: for a group, it names the node set of the group instead, so the
  // sentence stays whole ("BMC of c[001-003] does not answer"); the badge counts the hosts.
  const text = many && ev.host !== null ? ev.text.replaceAll(ev.host, set) : ev.text;
  return (
    <ActivityFeed.Item
      key={ev.id}
      icon={icon}
      intent={intent}
      timestamp={<RelativeTime value={ev.ts} now={now} />}
    >
      <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
        <span className="font-medium">{kindLabel(ev.kind)}</span>
        {ev.hosts.length > 0 &&
          (!many ? (
            <Link href={`/hosts/${ev.hosts[0]}`} className="font-mono text-sm">
              {ev.hosts[0]}
            </Link>
          ) : (
            <span className="line-clamp-2 font-mono text-sm wrap-anywhere" title={set}>
              {set}
            </span>
          ))}
        {many && <Badge size="sm">{ev.hosts.length} hosts</Badge>}{' '}
        <span className="text-xs text-(--color-text-secondary)">{who}</span>
      </span>
      <span
        className="line-clamp-2 text-xs wrap-anywhere text-(--color-text-secondary)"
        title={text}
      >
        {text}
      </span>
    </ActivityFeed.Item>
  );
}

/**
 * The events of the packs and the audit trail, newest first. A single host links to its page.
 * `waiting`: why some may be missing, while a source has not answered.
 */
export function Feed({
  events,
  now,
  waiting,
}: {
  events: ClusterEvent[];
  now: number;
  waiting: string | null;
}) {
  const rows = useMemo(() => groupEvents(events.slice(0, RAW_EVENTS)).slice(0, ROWS), [events]);
  if (rows.length === 0) {
    if (waiting !== null) return <NoDataYet waiting={waiting} />;
    return (
      <EmptyState
        compact
        icon={History}
        title="No event yet"
        description="The packs and the audit trail write their events here."
      />
    );
  }
  return (
    <>
      <ActivityFeed aria-label="Activity">{rows.map((ev) => eventRow(ev, now))}</ActivityFeed>
      {waiting !== null && <p className="mt-3 text-sm text-(--color-text-secondary)">{waiting}</p>}
    </>
  );
}
