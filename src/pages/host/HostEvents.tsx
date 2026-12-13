import type { ClusterEvent } from '../../data/model';
import { Feed } from '../../components/Feed';
import { Panel } from '../../components/Panel';

/** The events of the host, newest first: the Supervision events log and the audit trail. */
export function HostEvents({ events, now }: { events: ClusterEvent[]; now: number }) {
  return (
    <Panel title="Events" sub="Supervision events log and audit trail" fill scroll>
      {events.length === 0 ? (
        <p className="text-sm text-(--color-text-secondary)">
          No event: nothing happened on this host yet.
        </p>
      ) : (
        <Feed events={events} now={now} label="Event log" />
      )}
    </Panel>
  );
}
