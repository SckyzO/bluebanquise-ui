import { DataTable, EmptyState, RelativeTime, type ColumnDef } from '@sckyzo/cosmos-react';
import { Cpu } from 'lucide-react';
import { useMemo } from 'react';
import { JobId } from '../../components/JobId';
import { Panel } from '../../components/Panel';
import type { SlurmJob, Snapshot } from '../../data/model';
import { useSnapshot } from '../../data/source';

const selectNow = (s: Snapshot) => s.now;

/** The Slurm jobs running on the host, newest start first. */
export function JobsTab({ jobs }: { jobs: SlurmJob[] }) {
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
      <Panel title="Jobs" sub="Running on this host, from slurmrestd">
        <EmptyState
          compact
          icon={Cpu}
          title="No job running on this host"
          description="Jobs Slurm runs on it show up here."
        />
      </Panel>
    );
  }
  return (
    <Panel title="Jobs" sub="Running on this host, from slurmrestd" flush>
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
