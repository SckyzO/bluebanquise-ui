import { NodeStateBar, type ColumnDef, type DataTableSort } from '@sckyzo/cosmos-react';
import { useCallback, useMemo } from 'react';
import { Link } from 'react-router';
import { useLayerMarks } from '../../components/maps/useRackLines';
import { AppTable, type AppTableProps } from '../../components/table/AppTable';
import { Cut, Nothing } from '../../components/table/cells';
import { listOf } from '../../components/table/pageOf';
import { nameWidth, useWindow } from '../../components/table/widths';
import { countText } from '../../data/clusterSize';
import type { Host } from '../../data/model';
import { fold } from '../../data/nodeset';
import type { waitingForStates } from '../../data/packs';
import { compare } from '../../data/units';
import type { PackState } from '../../data/wire';
import { rackRows, shareNotOk, type RackRow } from './rackRows';
import { StaleNotes } from './StaleNotes';

/** What the reader picked on the tab. */
export type RacksView = { search: string; sort: DataTableSort; page: number; showAll: boolean };

type Row = RackRow & {
  /** Its hosts, folded. */
  set: string;
  /** Null for a set too long for an address. */
  href: string | null;
};

const NO_DATA = 'No data yet';
const LABELS = { searchPlaceholder: 'Search a rack' };

const rowKey = (r: Row) => r.rack;
const rowHref = (r: Row) => r.href ?? undefined;

/** "32 / 32" */
const share = (r: Row) => `${countText(r.notOk)} / ${countText(r.hosts.length)}`;

/** The hosts of a rack. For their title too, a second link to the page that the row opens. */
function Nodes({ row: { set, href } }: { row: Row }) {
  const text = <Cut text={set} className="font-mono" />;
  return href === null ? (
    text
  ) : (
    <Link to={href} tabIndex={-1} className="text-brand-600 dark:text-brand-400 block">
      {text}
    </Link>
  );
}

function Bar({ counts, waiting }: { counts: RackRow['counts']; waiting: boolean }) {
  const { states } = useLayerMarks('fed');
  return (
    <NodeStateBar states={states} counts={waiting ? {} : counts} labels={{ empty: NO_DATA }} />
  );
}

/** How many hosts of the rack are in the state. */
function countColumn(state: PackState, label: string, width: string, waiting: boolean) {
  const count = (r: Row) => r.counts[state] ?? 0;
  return {
    key: state,
    label,
    width,
    align: 'end',
    render: (r) =>
      waiting ? (
        <Nothing word="no data yet" />
      ) : count(r) === 0 ? (
        <Nothing word="none" />
      ) : (
        countText(count(r))
      ),
    sortable: true,
    sortValue: count,
  } satisfies ColumnDef<Row>;
}

/**
 * The columns there are: no island where no host has one, no state on a site with no pack. The
 * counts by state leave a window under 1400 px: the bar has them, and the last column their total.
 */
function racksColumns(
  rows: readonly Row[],
  { states, waiting, roomy }: { states: boolean; waiting: boolean; roomy: boolean }
): ColumnDef<Row>[] {
  // The place of each name in natural order: the table compares texts letter by letter.
  const inOrder = (names: Iterable<string>) =>
    new Map([...new Set(names)].sort(compare).map((name, i) => [name, i]));
  const racks = inOrder(rows.map((r) => r.rack));
  const islands = inOrder(rows.flatMap((r) => r.island ?? []));
  return [
    {
      key: 'rack',
      label: 'Rack',
      width: nameWidth([...racks.keys()]),
      render: (r) => <Cut text={r.rack} className="font-mono font-medium" />,
      sortable: true,
      sortValue: (r) => racks.get(r.rack) ?? null,
      searchValue: (r) => r.rack,
    },
    ...(islands.size > 0
      ? [
          {
            key: 'island',
            label: 'Island',
            width: '9rem',
            render: (r) => (r.island === null ? <Nothing word="none" /> : <Cut text={r.island} />),
            sortable: true,
            sortValue: (r) => islands.get(r.island ?? '') ?? null,
            searchValue: (r) => r.island ?? '',
          } satisfies ColumnDef<Row>,
        ]
      : []),
    {
      key: 'hosts',
      label: 'Hosts',
      width: states ? nameWidth(rows.map((r) => r.set)) : undefined,
      render: (r) => <Nodes row={r} />,
    },
    ...(states
      ? [
          {
            key: 'states',
            label: 'States',
            minWidth: '8rem',
            render: (r) => <Bar counts={r.counts} waiting={waiting} />,
          } satisfies ColumnDef<Row>,
          ...(roomy
            ? [
                countColumn('error', 'Error', '6rem', waiting),
                countColumn('maintenance', 'Maintenance', '9rem', waiting),
                countColumn('unknown', 'Unknown', '7.5rem', waiting),
              ]
            : []),
          {
            key: 'notOk',
            label: 'Not OK',
            width: '6.5rem',
            align: 'end',
            render: (r) => (waiting ? <Nothing word="no data yet" /> : share(r)),
            sortable: true,
            sortValue: shareNotOk,
          } satisfies ColumnDef<Row>,
        ]
      : []),
  ];
}

/** A rack on a phone: its name and how much of it is not OK, where it is and its hosts, its bar. */
const rackLines =
  (states: boolean, waiting: boolean): NonNullable<AppTableProps<Row>['phone']> =>
  (r) => ({
    first: (
      <>
        <span className="font-mono">{r.rack}</span>
        {states && !waiting ? (
          <span className="text-sm">{r.notOk === 0 ? 'All OK' : `${share(r)} not OK`}</span>
        ) : (
          <span className="text-sm">
            {countText(r.hosts.length)} {r.hosts.length === 1 ? 'host' : 'hosts'}
          </span>
        )}
      </>
    ),
    second: r.island === null ? r.set : `${r.island} · ${r.set}`,
    below: states ? <Bar counts={r.counts} waiting={waiting} /> : undefined,
  });

/**
 * A row per rack of the inventory, the most touched first, which opens its hosts. A viewer gets it
 * too: it says no more than the map. The search, the sort and the page are the page's to keep while
 * another tab shows, and stay out of the URL: `q` is the Hosts tab's.
 */
export function RacksTab({
  hosts,
  waiting,
  view,
  onViewChange,
}: {
  /** Every host: those with no rack have no row. */
  hosts: readonly Host[];
  waiting: ReturnType<typeof waitingForStates>;
  view: RacksView;
  /** The same from one render to the next, or the table draws its rows again. */
  onViewChange: (change: Partial<RacksView>) => void;
}) {
  const { roomy } = useWindow();
  const states = waiting !== 'noPack';
  const known = waiting === null;
  const unread = states && !known;
  const rows = useMemo(
    () =>
      rackRows(hosts, known).map((row): Row => {
        const set = fold(row.hosts);
        return { ...row, set, href: listOf(set) };
      }),
    [hosts, known]
  );
  const columns = useMemo(
    () => racksColumns(rows, { states, waiting: unread, roomy }),
    [rows, states, unread, roomy]
  );
  const phone = useMemo(() => rackLines(states, unread), [states, unread]);
  // A narrower window takes a column away: nothing would say any more that it sorts the rows.
  const { sort } = view;
  const sorted = sort !== null && columns.some((c) => c.key === sort.key) ? sort : null;

  const setSearch = useCallback((search: string) => onViewChange({ search }), [onViewChange]);
  const setSort = useCallback(
    (next: DataTableSort) => onViewChange({ sort: next }),
    [onViewChange]
  );
  const setPage = useCallback((page: number) => onViewChange({ page }), [onViewChange]);
  const setShowAll = useCallback((showAll: boolean) => onViewChange({ showAll }), [onViewChange]);

  return (
    <div className="flex flex-col gap-4">
      <StaleNotes />
      <AppTable
        place="page"
        aria-label="Racks"
        data-shortcut-filter=""
        rows={rows}
        columns={columns}
        phone={phone}
        rowKey={rowKey}
        rowHref={rowHref}
        searchValue={view.search}
        onSearchChange={setSearch}
        sort={sorted}
        onSortChange={setSort}
        page={view.page}
        onPageChange={setPage}
        showAll={view.showAll}
        onShowAllChange={setShowAll}
        labels={LABELS}
        emptyTitle="No rack matches this search"
        emptyDescription="Clear the search to see every rack."
      />
    </div>
  );
}
