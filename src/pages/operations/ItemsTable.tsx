// Now's table: one row per item, part of one, or return; its stage, its nodes, its age, what it is,
// who is on it, its last update, and the action it offers. A click, or Enter, on a row opens its
// panel. A viewer reads no free text (types.ts): the public titles, and who, when and the kind of an
// update. A row is keyed by its node set, never by its cause, which carries reasons.
import { Button, buttonClass, type ColumnDef } from '@sckyzo/cosmos-react';
import { useCallback, useMemo, type ReactNode } from 'react';
import { Link } from 'react-router';
import { ACTION_ICONS } from '../../components/actionIcons';
import { useTimeZone } from '../../app/time';
import { OperatorButton } from '../../components/OperatorButton';
import { RefreshError } from '../../components/RefreshError';
import { AppTable } from '../../components/table/AppTable';
import { useWindow } from '../../components/table/widths';
import type { HostDetail } from '../../data/model';
import { fold } from '../../data/nodeset';
import { selectNow, useSnapshot } from '../../data/source';
import { cardLines } from './cardLines';
import { Age, LastUpdateCell, Nodes, StageCell, What, Who } from './itemCells';
import { NODES_COLUMN, NODES_COLUMN_WIDEST, ageOf, factsOf } from './itemText';
import { oldDetails } from './oldDetails';
import { rowKeyOf } from './rowFocus';
import { STAGE_ORDER, freeHosts, titleOf } from './rows';
import type { Row } from './stages';

const PAGE_SIZE = 25;

// The table fits a 1280 px page with the sidebar open, with no inner scroll: about 950 px,
// less the 15 to 17 px main's scrollbar takes on Windows and Linux, so 933. Stage, Nodes, Age
// and Who take lengths; What and Last update, the only auto columns, share the rest, each at least
// this (DataTable gives every auto column the largest minWidth).
// 8 + 9 + 6.5 + 8 rem, 2 × 10 rem and the 96 px action column: 920 px. From 1920 px, Nodes has 12.
const SHARED_MIN = '10rem';

const ACTION_LABELS: Record<NonNullable<Row['action']>, string> = {
  take: 'Assign to me',
  takeOver: 'Reassign…',
  finish: 'Finish',
};

// Finish opens the page of the host: it does nothing by itself.
const ROW_ICONS = {
  take: ACTION_ICONS.assign,
  takeOver: ACTION_ICONS.reassign,
  finish: undefined,
};

/** The time a row's Last update shows; null for a step or a count, which have none. */
function updateAt(row: Row): number | null {
  if (row.lastUpdate?.kind === 'out') return row.at;
  return row.lastUpdate?.kind === 'entry' ? row.lastUpdate.at : null;
}

/** Who the Who column names first: its sort. */
const whoName = (row: Row) => row.who.holders[0]?.user ?? row.who.startedBy ?? '';

function Action({
  row,
  canWrite,
  onTake,
  onTakeOver,
}: {
  row: Row;
  canWrite: boolean;
  onTake(hosts: string[]): void;
  onTakeOver(row: Row): void;
}) {
  if (row.action === null) return null;
  const label = ACTION_LABELS[row.action];
  // The nodes name the button among the others of the table.
  const name = `${label} ${fold(row.hosts)}`;
  if (!canWrite) {
    return (
      <OperatorButton
        size="xs"
        variant="secondary"
        icon={ROW_ICONS[row.action]}
        className="-my-1"
        aria-label={name}
      >
        {label}
      </OperatorButton>
    );
  }
  switch (row.action) {
    case 'take':
      // The nodes nobody holds, as the board says: what it takes is what the toast names.
      return (
        <Button
          size="xs"
          variant="secondary"
          className="-my-1"
          icon={ACTION_ICONS.assign}
          aria-label={name}
          onClick={() => onTake(freeHosts(row))}
        >
          {label}
        </Button>
      );
    case 'takeOver':
      return (
        <Button
          size="xs"
          variant="secondary"
          className="-my-1"
          icon={ACTION_ICONS.reassign}
          aria-label={name}
          onClick={() => onTakeOver(row)}
        >
          {label}
        </Button>
      );
    case 'finish':
      return (
        <Link
          to={`/hosts/${row.hosts[0]}`}
          aria-label={name}
          className={`-my-1 ${buttonClass({ variant: 'secondary', size: 'xs' })}`}
        >
          {label}
        </Link>
      );
  }
}

/**
 * The rows, 25 a page, each column sortable; with no sort, the default order of `stagesOf`. Assign
 * to me hands over the nodes nobody holds, Reassign… the row, for its dialog; Finish opens the host
 * page. A click, or Enter, on a row hands it to `onOpen`, for its panel; a click on its action does
 * not. `canRead` false shows no free text, `canWrite` false disables the actions. With no row, the
 * empty state says why: the filters are the caller's, so `DataTable` cannot tell nothing to show
 * from everything filtered out.
 */
export function ItemsTable({
  rows,
  details,
  canWrite,
  canRead,
  onTake,
  onTakeOver,
  onOpen,
  emptyTitle,
  emptyDescription,
  emptyAction,
}: {
  rows: Row[];
  /** The details of the nodes in maintenance. */
  details: ReadonlyMap<string, HostDetail>;
  canWrite: boolean;
  canRead: boolean;
  onTake(hosts: string[]): void;
  onTakeOver(row: Row): void;
  onOpen(row: Row): void;
  emptyTitle: string;
  emptyDescription?: string;
  emptyAction?: ReactNode;
}) {
  const now = useSnapshot(selectNow);
  const timeZone = useTimeZone();
  const { wide, widest } = useWindow();
  const nodesColumn = widest ? NODES_COLUMN_WIDEST : NODES_COLUMN;
  const columns = useMemo<ColumnDef<Row>[]>(
    () => [
      {
        key: 'stage',
        label: 'Stage',
        width: '8rem',
        render: (row) => <StageCell row={row} />,
        sortable: true,
        sortValue: (row) => STAGE_ORDER[row.stage],
      },
      {
        key: 'nodes',
        label: 'Nodes',
        width: nodesColumn.width,
        render: (row) => <Nodes row={row} setMax={nodesColumn.setMax} oneLine={widest} />,
        sortable: true,
        sortValue: (row) => row.hosts.length,
      },
      {
        key: 'age',
        label: 'Age',
        width: '6.5rem',
        align: 'end',
        render: (row) => <Age row={row} now={now} timeZone={timeZone} />,
        sortable: true,
        sortValue: (row) => ageOf(row, now),
      },
      {
        key: 'what',
        label: 'What',
        minWidth: SHARED_MIN,
        render: (row) => (
          <>
            <What
              row={row}
              facts={widest ? factsOf(row, now, timeZone) : ''}
              oneLine={wide}
              canRead={canRead}
            />
            <RefreshError error={oldDetails(row.hosts, details)} />
          </>
        ),
        sortable: true,
        // The public title for a viewer: a sort on the hidden one would tell it.
        sortValue: (row) => titleOf(row, canRead).toLowerCase(),
      },
      {
        key: 'who',
        label: 'Who',
        width: '8rem',
        render: (row) => <Who row={row} />,
        sortable: true,
        sortValue: whoName,
      },
      {
        key: 'update',
        label: 'Last update',
        minWidth: SHARED_MIN,
        // "Assign to me" with its icon is wider than the 96 px of its column, and goes over the end of
        // this one.
        render: (row) => (
          <div className="pe-3">
            <LastUpdateCell row={row} now={now} />
          </div>
        ),
        sortable: true,
        sortValue: updateAt,
      },
    ],
    [details, canRead, now, timeZone, wide, widest, nodesColumn]
  );
  const phone = useCallback(
    (row: Row) => ({
      ...cardLines({ row, now, canRead, isNew: row.isNew }),
      below: <RefreshError error={oldDetails(row.hosts, details)} />,
    }),
    [details, canRead, now]
  );
  return (
    <AppTable
      place="page"
      aria-label="Items"
      rows={rows}
      columns={columns}
      phone={phone}
      // The node set: a node is in one row at most. The focus finds a row by it (`rowFocus.ts`).
      rowKey={rowKeyOf}
      onRowClick={onOpen}
      // My rows have an edge; their Stage cell says it in words.
      rowIntent={(row) => (row.who.mine ? 'brand' : undefined)}
      renderRowAction={(row) => (
        <Action row={row} canWrite={canWrite} onTake={onTake} onTakeOver={onTakeOver} />
      )}
      pageSize={PAGE_SIZE}
      emptyTitle={emptyTitle}
      emptyDescription={emptyDescription}
      emptyAction={emptyAction}
    />
  );
}
