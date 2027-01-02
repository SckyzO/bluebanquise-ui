import type { ColumnDef } from '@sckyzo/cosmos-react';

/**
 * The rows that Cosmos's table keeps for this search and these column filters, by its own rules: it
 * does not say which rows it hides, and exports none of the functions that choose them. The search,
 * trimmed and in any case, is looked for in a column's `searchValue`, or else its `filterValue`; the
 * row's value must be among the picked ones of each column that has some.
 */
export function shownBy<T>(
  rows: readonly T[],
  columns: readonly ColumnDef<T>[],
  search: string,
  filters: Readonly<Record<string, ReadonlySet<string>>>
): T[] {
  const needle = search.trim().toLowerCase();
  const textOf = (column: ColumnDef<T>, row: T) =>
    (column.searchValue ?? column.filterValue)?.(row) ?? '';
  return rows.filter(
    (row) =>
      (needle === '' ||
        columns.some((column) => textOf(column, row).toLowerCase().includes(needle))) &&
      columns.every((column) => {
        const picked = filters[column.key];
        return !picked?.size || picked.has(column.filterValue?.(row) ?? '');
      })
  );
}
