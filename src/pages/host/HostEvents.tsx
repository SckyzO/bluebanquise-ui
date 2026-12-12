import {
  RelativeTime,
  Timeline,
  type TimelineIntent,
  type TimelineItem,
} from '@sckyzo/cosmos-react';
import { useMemo } from 'react';
import type { ClusterEvent } from '../../data/model';
import { Panel } from '../../components/Panel';

const INTENT: Record<ClusterEvent['kind'], TimelineIntent> = {
  Error: 'danger',
  Action: 'warning',
  Acknowledge: 'success',
  MaintenanceStart: 'brand',
  MaintenanceEnd: 'success',
  Note: 'brand',
  Firing: 'danger',
  Resolved: 'success',
  AUDIT: 'neutral',
};

const SHOWN = 30;

/** The events of the host, newest first: the Supervision events log and the audit trail. */
export function HostEvents({ events, now }: { events: ClusterEvent[]; now: number }) {
  const items = useMemo<TimelineItem[]>(
    () =>
      events.slice(0, SHOWN).map((e) => ({
        id: e.id,
        title: e.kind === 'AUDIT' ? 'Audit line' : e.kind.replace(/([a-z])([A-Z])/g, '$1 $2'),
        description: e.text,
        meta: e.user,
        time: <RelativeTime value={e.ts} now={now} />,
        intent: INTENT[e.kind],
      })),
    [events, now]
  );
  return (
    <Panel title="Events" sub="Supervision events log and audit trail" fill scroll>
      {items.length === 0 ? (
        <p className="text-sm text-(--color-text-secondary)">
          No event: nothing happened on this host yet.
        </p>
      ) : (
        <Timeline items={items} />
      )}
    </Panel>
  );
}
