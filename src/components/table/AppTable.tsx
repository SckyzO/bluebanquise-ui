// The app's table over Cosmos's: its frame, its rows per page and its cards on a phone are set
// here, once for every page, and its density is Customize's.
import { DataTable, type ColumnDef, type DataTableProps } from '@sckyzo/cosmos-react';
import { useMemo, type ReactNode } from 'react';
import { useWindow } from './widths';

/** What a row's card says on a phone. */
type Lines = {
  /** Its first element is cut where the line ends; what follows it is whole, at the end. */
  first: ReactNode;
  /** Null for a card of one line. */
  second: ReactNode | null;
};

/** What the wrapper sets. `never`, and not only left out, so that a spread cannot bring one in. */
type SetHere = 'density' | 'mobileLayout' | 'card';

export type AppTableProps<T> = Omit<DataTableProps<T>, SetHere> & {
  [K in SetHere]?: never;
} & {
  /** Alone on a page, with its own frame, or in a card or a drawer, which has one. */
  place: 'page' | 'card';
  /**
   * The two lines of a row on a phone, in place of its columns, whose search, sort and filters
   * stay. Keep it the same from one render to the next, as the columns. Without it, a card lists
   * the columns as Cosmos does.
   */
  phone?: (row: T) => Lines;
};

const PAGE_SIZE = { page: 50, card: 10 };

// About 68 px with the card's padding, and 44 at least, for a finger: one line in Compact.
function TwoLines({ first, second }: Lines) {
  return (
    <div className="flex min-h-6 min-w-0 flex-col justify-center gap-1">
      <div className="flex min-h-5.5 min-w-0 items-center justify-between gap-3 *:not-first:shrink-0 *:first:min-w-0 *:first:truncate">
        {/* A text alone is no element, and would not be cut. */}
        {typeof first === 'string' ? <span>{first}</span> : first}
      </div>
      {second !== null && (
        <div className="truncate text-xs text-(--color-text-secondary)">{second}</div>
      )}
    </div>
  );
}

/** The columns as a phone draws them: the first holds the two lines, the others are hidden. */
function phoneColumns<T>(columns: ColumnDef<T>[], phone: (row: T) => Lines): ColumnDef<T>[] {
  return columns.map((column, i) =>
    i === 0
      ? { ...column, mobile: 'title', render: (row) => <TwoLines {...phone(row)} /> }
      : { ...column, mobile: 'hidden' }
  );
}

export function AppTable<T>({
  place,
  phone,
  columns,
  pageSize = PAGE_SIZE[place],
  pagination = 'auto',
  ...props
}: AppTableProps<T>) {
  const { phone: onPhone } = useWindow();
  // The table searches, filters and sorts its rows again when its columns change.
  const shown = useMemo(
    () => (onPhone && phone ? phoneColumns(columns, phone) : columns),
    [onPhone, phone, columns]
  );
  return (
    <DataTable
      {...props}
      columns={shown}
      pageSize={pageSize}
      pagination={pagination}
      card={place === 'page'}
      mobileLayout={onPhone ? 'cards' : 'scroll'}
    />
  );
}
