// The app's table over Cosmos's: its frame, its rows per page and its cards on a phone are set
// here, once for every page, and its density is Customize's.
import { Button, DataTable, type ColumnDef, type DataTableProps } from '@sckyzo/cosmos-react';
import { memo, useMemo, type ReactNode } from 'react';
import { shownBy } from './shownBy';
import { Cut } from './cells';
import { useWindow } from './widths';

/**
 * What a row's card says on a phone. A string is cut where its line ends, with the whole text as
 * its title. In a line that is not a string, the page puts its long text in `Cut`, which is a
 * block: beside other text, it needs a flex row.
 */
type Lines = {
  /** Its first element is cut where the line ends; what follows it is whole, at the end. */
  first: ReactNode;
  /** The first line takes as many lines as its text needs: its card opens nothing more. */
  wraps?: boolean;
  /** Null for a card of one line. */
  second: ReactNode | null;
  /** Under the two lines, whole: it wraps, and nothing cuts it. */
  below?: ReactNode;
};

/** What the wrapper sets. `never`, and not only left out, so that a spread cannot bring one in. */
type SetHere =
  | 'density'
  | 'defaultDensity'
  | 'defaultPageSize'
  | 'mobileLayout'
  | 'card'
  | 'scrollToTopOnChange'
  | 'cardsSelectAll';

export type AppTableProps<T> = Omit<DataTableProps<T>, SetHere> & {
  [K in SetHere]?: never;
} & {
  /**
   * Alone on a page, with its own frame, or in a card or a drawer, which has one. On a page the
   * column names and the bar of the selection stay in view as the page scrolls; a card with many
   * rows asks for it with `stickyHeader="page"`.
   */
  place: 'page' | 'card';
  /**
   * The two lines of a row on a phone, in place of its columns, whose search, sort and filters
   * stay. Keep it the same from one render to the next, as the columns. Without it, a card lists
   * the columns as Cosmos does.
   */
  phone?: (row: T) => Lines;
  /**
   * The text of the page's own search (`ListSearch`), which keeps the rows that the table's would.
   * The page goes back to its first page and its top when it changes.
   */
  search?: string;
  /** Empties that search and the other filters, from "Clear filters" in a table with no row left. */
  onClear?: () => void;
};

const PAGE_SIZE = { page: 50, card: 10 };

const cutText = (line: ReactNode) => (typeof line === 'string' ? <Cut text={line} /> : line);

// About 68 px with the card's padding, and 44 at least, for a finger: one line in Compact.
// What follows the text of a first line, a badge or a button, is whole and at its end.
const FIRST_LINE =
  'flex min-h-5.5 min-w-0 justify-between gap-3 *:not-first:shrink-0 *:first:min-w-0';

function CardLines({ first, wraps = false, second, below }: Lines) {
  return (
    <div className="flex min-h-6 min-w-0 flex-col justify-center gap-1">
      <div className={`${FIRST_LINE} ${wraps ? 'items-start' : 'items-center *:first:truncate'}`}>
        {wraps ? first : cutText(first)}
      </div>
      {second !== null && (
        <div className="truncate text-xs text-(--color-text-secondary)">{cutText(second)}</div>
      )}
      {below}
    </div>
  );
}

/** The columns as a phone draws them: the first holds the two lines, the others are hidden. */
function phoneColumns<T>(columns: ColumnDef<T>[], phone: (row: T) => Lines): ColumnDef<T>[] {
  return columns.map((column, i) =>
    i === 0
      ? { ...column, mobile: 'title', render: (row) => <CardLines {...phone(row)} /> }
      : { ...column, mobile: 'hidden' }
  );
}

function Table<T>({
  place,
  phone,
  columns,
  pageSize = PAGE_SIZE[place],
  pagination = 'auto',
  stickyHeader = place === 'page' ? 'page' : 'box',
  rows,
  search = '',
  filters,
  onClear,
  emptyAction,
  ...props
}: AppTableProps<T>) {
  const { phone: onPhone } = useWindow();
  // The table searches, filters and sorts its rows again when its columns change.
  const shown = useMemo(
    () => (onPhone && phone ? phoneColumns(columns, phone) : columns),
    [onPhone, phone, columns]
  );
  const canClear = onClear !== undefined;
  const found = useMemo(() => {
    if (search.trim() === '') return rows;
    const matches = shownBy(rows, columns, search, {});
    // When its own filters hide the last rows, the table offers a "Clear filters" that would leave
    // this search. With no row at all it shows the one below, which empties both.
    return canClear && shownBy(matches, columns, '', filters ?? {}).length === 0 ? [] : matches;
  }, [rows, columns, search, filters, canClear]);
  return (
    <DataTable
      {...props}
      rows={found}
      filters={filters}
      emptyAction={
        onClear && search.trim() !== '' && rows.length > 0 ? (
          <Button variant="secondary" size="sm" onClick={onClear}>
            Clear filters
          </Button>
        ) : (
          emptyAction
        )
      }
      columns={shown}
      pageSize={pageSize}
      pagination={pagination}
      stickyHeader={stickyHeader}
      scrollToTopOnChange
      cardsSelectAll
      card={place === 'page'}
      mobileLayout={onPhone ? 'cards' : 'scroll'}
    />
  );
}

/**
 * Drawn again only when a prop changes, since Cosmos's table draws every row: a page that follows
 * the snapshot renders at every tick. Keep each prop the same from one render to the next. The cast
 * keeps the type of the rows, which `memo` loses.
 */
export const AppTable = memo(Table) as typeof Table;
