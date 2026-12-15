import {
  DataTable,
  RelativeTime,
  SegmentedControl,
  Tooltip,
  type ColumnDef,
} from '@sckyzo/cosmos-react';
import { useMemo, useState } from 'react';
import { Panel } from '../../components/Panel';
import type { SlurmJob, Snapshot } from '../../data/model';
import { useSnapshot } from '../../data/source';

const selectJobs = (s: Snapshot) => s.jobs;
const selectNow = (s: Snapshot) => s.now;

type View = 'running' | 'pending';
const OPTIONS = [
  { value: 'running' as const, label: 'Running' },
  { value: 'pending' as const, label: 'Pending' },
];

const mono = (text: string | number) => <span className="font-mono">{text}</span>;
const time = (at: number | null, now: number) =>
  at === null ? '—' : <RelativeTime value={at} now={now} />;

// The node set of an allocation can be long: the cell cuts it, the tooltip (and the focus) gives it whole.
function Nodes({ nodes }: { nodes: string }) {
  return (
    <Tooltip content={<span className="font-mono break-all">{nodes}</span>}>
      <span tabIndex={0} className="block max-w-40 truncate font-mono">
        {nodes}
      </span>
    </Tooltip>
  );
}

export function Jobs() {
  const jobs = useSnapshot(selectJobs);
  const now = useSnapshot(selectNow);
  const [view, setView] = useState<View>('running');
  const columns = useMemo<ColumnDef<SlurmJob>[]>(() => {
    const head: ColumnDef<SlurmJob>[] = [
      { key: 'id', label: 'Job', render: (j) => mono(j.id) },
      { key: 'name', label: 'Name', render: (j) => j.name },
      { key: 'user', label: 'User', render: (j) => j.user },
      { key: 'partition', label: 'Partition', render: (j) => j.partition },
    ];
    const cpus: ColumnDef<SlurmJob> = {
      key: 'cpus',
      label: 'CPUs',
      align: 'end',
      render: (j) => (j.cpus === null ? '—' : j.cpus),
    };
    return view === 'running'
      ? [
          ...head,
          { key: 'nodes', label: 'Nodes', render: (j) => <Nodes nodes={j.nodes} /> },
          cpus,
          { key: 'start', label: 'Started', render: (j) => time(j.start, now) },
        ]
      : [
          ...head,
          cpus,
          { key: 'submit', label: 'Submitted', render: (j) => time(j.submit, now) },
          { key: 'reason', label: 'Reason', minWidth: '14rem', render: (j) => j.reason },
        ];
  }, [view, now]);
  const rows = jobs[view];
  return (
    <Panel
      title="Jobs"
      sub={`${jobs.running.length} running and ${jobs.pending.length} pending, from slurmrestd`}
      action={
        <SegmentedControl
          aria-label="Jobs"
          size="sm"
          options={OPTIONS}
          value={view}
          onChange={setView}
        />
      }
      flush
    >
      <DataTable
        aria-label={view === 'running' ? 'Running jobs' : 'Pending jobs'}
        rows={rows}
        columns={columns}
        rowKey={(j) => j.id}
        pageSize={10}
        card={false}
        emptyTitle={view === 'running' ? 'No running job' : 'No pending job'}
        emptyDescription={
          view === 'running' ? 'Slurm runs no job right now.' : 'Every job submitted has started.'
        }
      />
    </Panel>
  );
}
