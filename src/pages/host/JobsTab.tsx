import { DataTable, RelativeTime, type ColumnDef } from '@sckyzo/cosmos-react';
import { useMemo } from 'react';
import { JobId } from '../../components/JobId';
import { Panel } from '../../components/Panel';
import type { SlurmJob, Snapshot } from '../../data/model';
import { useSnapshot } from '../../data/source';
import { NoJobs } from './JobsCard';
import type { PackInput } from './production';

const selectNow = (s: Snapshot) => s.now;

/** The Slurm jobs running on the host, newest start first; when none, the Jobs card's words. */
export function JobsTab({ input, jobs }: { input: PackInput; jobs: SlurmJob[] }) {
  const now = useSnapshot(selectNow);
  const columns = useMemo<ColumnDef<SlurmJob>[]>(
    () => [
      { key: 'id', label: 'Job', render: (j) => <JobId id={j.id} /> },
      { key: 'name', label: 'Name', render: (j) => j.name },
      { key: 'user', label: 'User', render: (j) => j.user },
      { key: 'account', label: 'Account', render: (j) => j.account },
      { key: 'partition', label: 'Partition', render: (j) => j.partition },
      {
        key: 'nodes',
        label: 'Nodes',
        render: (j) => <span className="font-mono break-all">{j.nodes}</span>,
      },
      {
        key: 'cpus',
        label: 'CPUs',
        align: 'end',
        render: (j) => (j.cpus === null ? '—' : j.cpus),
      },
      {
        key: 'start',
        label: 'Started',
        render: (j) => (j.start === null ? '—' : <RelativeTime value={j.start} now={now} />),
      },
    ],
    [now]
  );
  if (jobs.length === 0) {
    return (
      <Panel title="Jobs">
        <NoJobs input={input} now={now} />
      </Panel>
    );
  }
  return (
    <Panel title="Jobs" sub="Running on this node" flush>
      <DataTable
        aria-label="Jobs on this host"
        rows={jobs}
        columns={columns}
        rowKey={(j) => j.id}
        pagination="auto"
        card={false}
      />
    </Panel>
  );
}
