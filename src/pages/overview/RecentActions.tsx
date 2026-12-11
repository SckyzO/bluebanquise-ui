import { Card, DataTable, RelativeTime, type ColumnDef } from '@sckyzo/cosmos-react';
import { useMemo } from 'react';
import { JobResult } from '../../components/JobResult';
import { cap } from '../../components/cap';
import type { ActionJob, Snapshot } from '../../data/model';
import { fold } from '../../data/nodeset';
import { useSnapshot } from '../../data/source';

const selectActions = (s: Snapshot) => s.actions;
const selectNow = (s: Snapshot) => s.now;

export function RecentActions() {
  const actions = useSnapshot(selectActions);
  const now = useSnapshot(selectNow);
  const rows = useMemo(
    () => [...actions].sort((a, b) => b.started - a.started).slice(0, 7),
    [actions]
  );
  const columns: ColumnDef<ActionJob>[] = useMemo(
    () => [
      { key: 'id', label: 'Job', render: (j) => <span className="font-mono">{j.id}</span> },
      {
        key: 'action',
        label: 'Action',
        render: (j) => (
          <>
            <span className="text-(--color-text-secondary)">{cap(j.pack)} · </span>
            {j.action}
          </>
        ),
      },
      {
        key: 'hosts',
        label: 'Hosts',
        render: (j) => <span className="font-mono">{fold(j.hosts)}</span>,
      },
      { key: 'by', label: 'By', render: (j) => j.by },
      { key: 'result', label: 'Result', render: (j) => <JobResult job={j} /> },
      {
        key: 'when',
        label: 'When',
        render: (j) => <RelativeTime value={j.started} now={now} />,
      },
    ],
    [now]
  );
  return (
    <Card padding="none">
      <Card.Header>
        <h2 className="text-base font-semibold">Recent actions</h2>
        <p className="text-sm text-(--color-text-secondary)">
          Jobs of the Supervision, Operation and Slurm packs, with who asked for them
        </p>
      </Card.Header>
      <DataTable
        aria-label="Recent actions"
        rows={rows}
        columns={columns}
        rowKey={(j) => j.id}
        emptyTitle="No action yet"
      />
    </Card>
  );
}
