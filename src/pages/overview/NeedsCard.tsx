// What needs someone: the first rows of Now, one line each, and what no row says, in links under
// them. Its actions, its filters and its details are in Operations, where a click on a row leads.
import { Link, type ColumnDef } from '@sckyzo/cosmos-react';
import { useCallback, useMemo, useRef, type CSSProperties } from 'react';
import { useNavigate } from 'react-router';
import { useRole } from '../../app/role';
import { useTimeZone } from '../../app/time';
import type { MapMode } from '../../components/maps/modes';
import { Panel } from '../../components/Panel';
import { RefreshError } from '../../components/RefreshError';
import { AppTable } from '../../components/table/AppTable';
import { useWindow } from '../../components/table/widths';
import { countText } from '../../data/clusterSize';
import { noDataText } from '../../data/noData';
import { selectSnapshot, useSnapshot, useSource } from '../../data/source';
import { useSizeClass } from '../../data/useSizeClass';
import { useConfig } from '../../config';
import { cardLines } from '../operations/cardLines';
import { Age, LastUpdateCell, Nodes, StageCell, What, Who } from '../operations/itemCells';
import { NODES_COLUMN_WIDEST } from '../operations/itemText';
import { missingTitle } from '../operations/missing';
import { rowKeyOf } from '../operations/rowFocus';
import type { Row } from '../operations/stages';
import { countOf, hrefOf, needsLinks, needsRows } from './needs';
import { useNowData } from './nowData';
import { useOverviewChoices } from './overviewChoices';
import { firstDataOf, useFittingRows } from './useFittingRows';

const ROWS_MAX = 10;
const PHONE_ROWS_MAX = 6;

const TITLE = 'What needs someone';

/** The height of `--rows` rows of one line, with the head of the table: paddings, text and border. */
const ROOM =
  'min-h-[calc(2*var(--spacing-cell-head)+1.34*var(--text-xs)+1px+var(--rows)*(2*var(--spacing-cell-body)+1.6*var(--text-sm)+1px))]';

/**
 * `mapMode`: the view of the map beside the list, each of its own height. `newsHeight`: the
 * height of the banner of the news above, which leaves less room.
 */
export function NeedsCard({ mapMode, newsHeight = 0 }: { mapMode: MapMode; newsHeight?: number }) {
  const { canRead } = useRole();
  const { can } = useSource();
  const timeZone = useTimeZone();
  const navigate = useNavigate();
  const snapshot = useSnapshot(selectSnapshot);
  const ops = useNowData();
  const { phone: onPhone, roomy, split, spacious } = useWindow();
  const { map, widgets } = useConfig().overview;
  // Without the map, the list has the whole width.
  const hasUpdate = split && map ? spacious : roomy;
  const { now } = snapshot;

  const large = useSizeClass() === 'large';
  const all = useMemo(() => needsRows(ops.stages, large), [ops.stages, large]);
  const count = countOf(all, ops.details);
  const { needsRows: chosen, look, cpuGpuTile } = useOverviewChoices();
  const most = Math.min(onPhone ? PHONE_ROWS_MAX : ROWS_MAX, chosen === 'auto' ? ROWS_MAX : chosen);
  const title = useRef<HTMLHeadingElement>(null);
  const { rows: max, isMeasured } = useFittingRows({
    // The tiles of a phone fill its window: the list is always past it.
    isOn: chosen === 'auto' && !onPhone,
    most,
    isSplit: split,
    firstData: firstDataOf(snapshot, canRead),
    // The role says which of the widgets are there.
    settledFor: [look, cpuGpuTile, map, mapMode, JSON.stringify(widgets), canRead, newsHeight].join(
      ' '
    ),
    inList: title,
  });
  const rows = useMemo(() => all.slice(0, max), [all, max]);
  const links = needsLinks({ snapshot, ops, canPlan: can.plans, canRead, timeZone });
  // While measured, the line of links is there, for those to come.
  const hasMore = all.length > rows.length || (isMeasured && links.length === 0);

  const columns = useMemo<ColumnDef<Row>[]>(
    () => [
      { key: 'stage', label: 'Stage', width: '8rem', render: (row) => <StageCell row={row} /> },
      {
        key: 'nodes',
        label: 'Nodes',
        width: NODES_COLUMN_WIDEST.width,
        // Every cell has one line: a count of nodes and its racks are cut, not wrapped.
        render: (row) => (
          <div className="truncate">
            <Nodes row={row} setMax={NODES_COLUMN_WIDEST.setMax} oneLine />
          </div>
        ),
      },
      {
        key: 'age',
        label: 'Age',
        width: '6.5rem',
        align: 'end',
        render: (row) => <Age row={row} now={now} timeZone={timeZone} />,
      },
      {
        key: 'what',
        label: 'What',
        minWidth: '10rem',
        render: (row) => <What row={row} brief canRead={canRead} />,
      },
      {
        key: 'who',
        label: 'Who',
        width: '8rem',
        render: (row) => <Who row={row} oneLine />,
      },
      ...(hasUpdate
        ? [
            {
              key: 'update',
              label: 'Last update',
              width: '16rem',
              render: (row: Row) => <LastUpdateCell row={row} now={now} />,
            },
          ]
        : []),
    ],
    [canRead, now, timeZone, hasUpdate]
  );
  const phone = useCallback(
    (row: Row) => cardLines({ row, now, canRead, isNew: false }),
    [now, canRead]
  );
  const { details } = ops;
  const open = useCallback((row: Row) => navigate(hrefOf(row, details)), [navigate, details]);

  // An empty list says that nothing needs anyone only while all it reads has fresh data.
  const waiting = ops.waiting.detected ?? null;
  return (
    <Panel
      title={TITLE}
      heading={title}
      flush
      fill
      action={
        <Link href="/operations">
          {count !== null && count > 0 && `All ${countText(count)} in `}Operations{' '}
          <span aria-hidden="true">→</span>
        </Link>
      }
    >
      <div
        className={isMeasured ? ROOM : undefined}
        style={isMeasured ? ({ '--rows': max } as CSSProperties) : undefined}
      >
        <AppTable
          place="card"
          aria-label={TITLE}
          rows={rows}
          columns={columns}
          phone={phone}
          rowKey={rowKeyOf}
          onRowClick={open}
          // My rows have an edge; their Stage cell says it in words.
          rowIntent={(row) => (row.who.mine ? 'brand' : undefined)}
          pagination={false}
          emptyTitle={
            waiting === null ? 'Nothing needs anyone' : missingTitle(waiting, now, timeZone)
          }
          emptyDescription={
            waiting !== null && waiting.since === null ? noDataText(waiting) : undefined
          }
        />
      </div>
      {(hasMore || links.length > 0) && (
        // At the end of the card, which the map beside it can make taller than its rows.
        <ul className="mt-auto flex flex-col gap-x-5 gap-y-2 px-4 py-3 sm:flex-row sm:flex-wrap">
          {hasMore && (
            <li>
              <Link href="/operations" className="text-xs">
                {count === null ? 'More' : `${countText(count - rows.length)} more`} in Operations
              </Link>
            </li>
          )}
          {links.map(({ key, text, href, old }) => (
            <li key={key} className="min-w-0 wrap-anywhere">
              <Link href={href} className="text-xs">
                {text}
              </Link>
              <RefreshError error={old} />
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
