import { Button, EmptyState, RelativeTime } from '@sckyzo/cosmos-react';
import { Briefcase } from 'lucide-react';
import { JobId } from '../../components/JobId';
import { Panel } from '../../components/Panel';
import type { SlurmJob, SlurmState } from '../../data/model';
import type { HostTab } from './tabs';

const SHOWN = 3;

/** The running Slurm jobs of the node, the three newest, with the link to the Jobs tab. */
export function JobsCard({
  host,
  jobs,
  slurm,
  now,
  onTab,
}: {
  host: string;
  /** The running jobs on the host, newest start first (`createJobsOn`). */
  jobs: SlurmJob[];
  slurm: SlurmState | null;
  now: number;
  onTab: (tab: HostTab) => void;
}) {
  const action = (
    <Button variant="ghost" size="sm" onClick={() => onTab('jobs')}>
      Jobs tab
    </Button>
  );
  if (jobs.length === 0) {
    return (
      <Panel title="Jobs" action={action} fill>
        <EmptyState
          compact
          icon={Briefcase}
          title={`No job runs on ${host}.`}
          description={
            slurm === null
              ? 'Not a Slurm node: no job runs here.'
              : slurm === 'drain'
                ? 'It is drained: no new job starts.'
                : undefined
          }
        />
      </Panel>
    );
  }
  return (
    <Panel title="Jobs" sub="Running on this node" action={action} fill>
      <ul className="space-y-2 text-sm">
        {jobs.slice(0, SHOWN).map((job) => (
          <li key={job.id}>
            <JobId id={job.id} /> {job.name}, {job.user},{' '}
            {job.start === null ? 'start unknown' : <RelativeTime value={job.start} now={now} />}
          </li>
        ))}
      </ul>
    </Panel>
  );
}
