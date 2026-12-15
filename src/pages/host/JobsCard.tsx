import { EmptyState, RelativeTime } from '@sckyzo/cosmos-react';
import { Briefcase } from 'lucide-react';
import { formatWhen, useTimeZone } from '../../app/time';
import { JobId } from '../../components/JobId';
import type { SlurmJob } from '../../data/model';
import { CardMeta, OverviewCard } from './OverviewCard';
import { dataAt, isStale, noFreshData, type PackInput } from './production';
import { TabLink } from './TabLink';
import type { HostTab } from './tabs';

const SHOWN = 3;

/**
 * Why no job runs on the host: the empty state of the Jobs card and of the Jobs tab. With no fresh
 * Slurm data it gives no last state: it says so, as the State card does.
 */
export function NoJobs({ input, now }: { input: PackInput; now: number }) {
  const timeZone = useTimeZone();
  const { name, slurm } = input.detail.host;
  return (
    <EmptyState
      compact
      icon={Briefcase}
      title={`No job runs on ${name}.`}
      description={
        isStale(input, 'slurm')
          ? noFreshData('slurm', dataAt(input, 'slurm'), (t) => formatWhen(t, now, timeZone))
          : slurm === null
            ? 'Not a Slurm node: no job runs here.'
            : slurm === 'drain'
              ? 'It is drained: no new job starts.'
              : undefined
      }
    />
  );
}

/** The running Slurm jobs of the node, the three newest, with the link to the Jobs tab. */
export function JobsCard({
  input,
  jobs,
  now,
  onTab,
}: {
  input: PackInput;
  /** The running jobs on the host, newest start first (`createJobsOn`). */
  jobs: SlurmJob[];
  now: number;
  onTab: (tab: HostTab) => void;
}) {
  const action = (
    <TabLink tab="jobs" onTab={onTab}>
      Jobs tab
    </TabLink>
  );
  if (jobs.length === 0) {
    return (
      <OverviewCard title="Jobs" action={action} fill>
        <NoJobs input={input} now={now} />
      </OverviewCard>
    );
  }
  return (
    <OverviewCard
      title="Jobs"
      meta={<CardMeta>Running on this node</CardMeta>}
      action={action}
      fill
    >
      <ul className="space-y-2 text-sm">
        {jobs.slice(0, SHOWN).map((job) => (
          <li key={job.id}>
            <JobId id={job.id} /> {job.name}, {job.user}
            {job.start !== null && (
              <>
                , <RelativeTime value={job.start} now={now} />
              </>
            )}
          </li>
        ))}
      </ul>
    </OverviewCard>
  );
}
