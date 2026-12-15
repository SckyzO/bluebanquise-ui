import { EmptyState, Link, RelativeTime, Timeline } from '@sckyzo/cosmos-react';
import { History } from 'lucide-react';
import { EVENT_LOOKS, kindLabel } from '../../components/eventLooks';
import { Panel } from '../../components/Panel';
import type { ClusterEvent } from '../../data/model';
import type { HostTab } from './tabs';

const SHOWN = 3;

/** The three newest events of the host, newest first, with the looks of the activity feed. */
export function ShortTimeline({
  events,
  now,
  onTab,
}: {
  /** The host's own events, newest first. */
  events: ClusterEvent[];
  now: number;
  onTab(tab: HostTab): void;
}) {
  return (
    <Panel title="Timeline">
      {events.length === 0 ? (
        <EmptyState compact icon={History} title="Nothing happened on this host yet." />
      ) : (
        <div className="space-y-2">
          <Timeline
            variant="dot"
            items={events.slice(0, SHOWN).map((ev) => {
              const { icon, intent } = EVENT_LOOKS[ev.kind];
              return {
                id: ev.id,
                title: kindLabel(ev.kind),
                description: ev.text,
                time: <RelativeTime value={ev.ts} now={now} />,
                icon,
                // The timeline has no `info` color: the feed's info is the brand's.
                intent: intent === 'info' ? 'brand' : intent,
              };
            })}
          />
          <Link
            href="?tab=events"
            onClick={(e) => {
              e.preventDefault();
              onTab('events');
            }}
          >
            All events
          </Link>
        </div>
      )}
    </Panel>
  );
}
