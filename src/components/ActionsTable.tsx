import { DataTable, RelativeTime, type ColumnDef } from '@sckyzo/cosmos-react';
import { useMemo } from 'react';
import type { ActionJob } from '../data/model';
import { fold } from '../data/nodeset';
import { cap } from './cap';
import { JobResult } from './JobResult';

/** The pack jobs of `rows`, as given: who asked for them, on which hosts, and where they are. */
export function ActionsTable({
  rows,
  now,
  label,
}: {
  rows: ActionJob[];
  now: number;
  label: string;
}) {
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
    <DataTable
      aria-label={label}
      rows={rows}
      columns={columns}
      rowKey={(j) => j.id}
      emptyTitle="No action yet"
      pagination="auto"
    />
  );
}
