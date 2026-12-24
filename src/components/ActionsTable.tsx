import { DataTable, RelativeTime, type ColumnDef } from '@sckyzo/cosmos-react';
import { useMemo } from 'react';
import { PACK_NAMES, actionName } from '../data/actionNames';
import type { ActionJob } from '../data/model';
import { fold } from '../data/nodeset';
import { ShortJobId } from './JobId';
import { JobResult } from './JobResult';

/** The pack jobs of `rows`, as given: who asked for them, on which hosts, and where they are. */
export function ActionsTable({
  rows,
  now,
  label,
  emptyTitle = 'No action yet',
  emptyDescription = 'Probes, maintenances, drains and power actions show up here once someone runs one.',
  pageSize,
  pageSizeOptions,
  onPageSizeChange,
}: {
  rows: ActionJob[];
  now: number;
  label: string;
  emptyTitle?: string;
  /** What the empty table says under its title. */
  emptyDescription?: string;
  /** Rows per page, with the sizes to pick from and what to do when one is picked. */
  pageSize?: number;
  pageSizeOptions?: readonly number[];
  onPageSizeChange?: (size: number) => void;
}) {
  const sizes = useMemo(
    () => (pageSizeOptions === undefined ? undefined : [...pageSizeOptions]),
    [pageSizeOptions]
  );
  const columns: ColumnDef<ActionJob>[] = useMemo(
    () => [
      { key: 'id', label: 'Job', render: (j) => <ShortJobId id={j.id} /> },
      {
        key: 'action',
        label: 'Action',
        render: (j) => (
          <>
            <span className="text-(--color-text-secondary)">{PACK_NAMES[j.pack]}: </span>
            {actionName(j.pack, j.action)}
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
      emptyTitle={emptyTitle}
      emptyDescription={emptyDescription}
      pageSize={pageSize}
      pageSizeOptions={sizes}
      onPageSizeChange={onPageSizeChange}
      pagination="auto"
      card={false}
    />
  );
}
