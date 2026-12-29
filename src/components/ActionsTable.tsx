import type { ColumnDef } from '@sckyzo/cosmos-react';
import { useCallback, useMemo, useRef, useState } from 'react';
import { useRole } from '../app/role';
import { PACK_NAMES, actionName } from '../data/actionNames';
import type { ActionJob } from '../data/model';
import { ShortJobId } from './JobId';
import { JobResult } from './JobResult';
import { JobResultDialog } from './JobResultDialog';
import { AppTable } from './table/AppTable';
import { Cut, Moment, NodeSet, Person } from './table/cells';

const idOf = (j: ActionJob) => j.id;
const actionText = (j: ActionJob) => `${PACK_NAMES[j.pack]}: ${actionName(j.pack, j.action)}`;

/**
 * The pack jobs of `rows`, as given: when, on which nodes, who asked for them, and where they are.
 * A log, the newest first, that does not sort. The result of one that failed opens in a dialog.
 */
export function ActionsTable({
  rows,
  now,
  label,
  ofHost = false,
  emptyTitle = 'No action yet',
  emptyDescription = 'Probes, maintenances, drains and power actions show up here once someone runs one.',
  pageSize,
  pageSizeOptions,
  onPageSizeChange,
}: {
  rows: ActionJob[];
  now: number;
  label: string;
  /** The actions of one host, whose page names it: no column for the nodes. */
  ofHost?: boolean;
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
  const { user } = useRole();
  // Here and not in its row, which a new action can push to the next page while it is read.
  const [shown, setShown] = useState<ActionJob | null>(null);
  const opener = useRef<HTMLElement>(null);
  const open = useCallback((job: ActionJob, from: HTMLElement) => {
    opener.current = from;
    setShown(job);
  }, []);
  const columns: ColumnDef<ActionJob>[] = useMemo(
    () => [
      {
        key: 'when',
        label: 'When',
        width: '9.25rem',
        align: 'end',
        render: (j) => <Moment at={j.started} now={now} />,
      },
      {
        key: 'action',
        label: 'Action',
        render: (j) => <Cut text={actionText(j)} className="font-medium" />,
      },
      ...(ofHost
        ? []
        : [
            {
              key: 'nodes',
              label: 'Nodes',
              width: '9.375rem',
              render: (j: ActionJob) => <NodeSet hosts={j.hosts} />,
            },
          ]),
      { key: 'who', label: 'Who', width: '8.125rem', render: (j) => <Person user={j.by} /> },
      {
        key: 'result',
        label: 'Result',
        width: '8.25rem',
        render: (j) => <JobResult job={j} onOpen={open} />,
      },
      { key: 'id', label: 'Job', width: '7.5rem', render: (j) => <ShortJobId id={j.id} /> },
    ],
    [now, ofHost, open]
  );
  const phone = useCallback(
    (j: ActionJob) => ({
      first: (
        <>
          <Cut text={actionText(j)} className="font-medium" />
          <JobResult job={j} onOpen={open} />
        </>
      ),
      second: (
        <span className="flex min-w-0 whitespace-pre">
          <span className="shrink-0">
            <Moment at={j.started} now={now} />
            {' · '}
          </span>
          {!ofHost && (
            <>
              <NodeSet hosts={j.hosts} />
              <span className="shrink-0">{' · '}</span>
            </>
          )}
          <span className="shrink-0">{j.by === user ? 'you' : j.by}</span>
        </span>
      ),
    }),
    [now, ofHost, user, open]
  );
  return (
    <>
      <AppTable
        place="card"
        aria-label={label}
        rows={rows}
        columns={columns}
        phone={phone}
        rowKey={idOf}
        emptyTitle={emptyTitle}
        emptyDescription={emptyDescription}
        pageSize={pageSize}
        pageSizeOptions={sizes}
        onPageSizeChange={onPageSizeChange}
      />
      {shown !== null && (
        <JobResultDialog job={shown} returnFocus={opener} onClose={() => setShown(null)} />
      )}
    </>
  );
}
