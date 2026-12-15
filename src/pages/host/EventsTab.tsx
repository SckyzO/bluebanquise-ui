import type { ActionJob, ClusterEvent } from '../../data/model';
import { HostEvents } from './HostEvents';
import { HostJobs } from './HostJobs';

/** The events of the host, then the jobs the packs ran on it. */
export function EventsTab({
  events,
  jobs,
  now,
}: {
  events: ClusterEvent[];
  jobs: ActionJob[];
  now: number;
}) {
  return (
    <div className="space-y-4">
      <HostEvents events={events} now={now} />
      <HostJobs jobs={jobs} now={now} />
    </div>
  );
}
