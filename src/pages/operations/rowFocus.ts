// The rows of Now's table, as the focus finds them: Escape on the issue panel gives the focus back
// to the row that holds its node, and a claim to the row that holds the first node it took (R-F3).
// `DataTable` puts each row's key on it, and the key of Now's rows is their node set.
import { expand, fold } from '../../data/nodeset';

/** The key of a row of Now's table: its node set. Node names, never a cause, which carries reasons. */
export const rowKeyOf = (row: { hosts: string[] }): string => fold(row.hosts);

/**
 * The row of Now's table that holds `node`, a tab stop: the table's row, or the card a phone shows
 * in its place, whichever is drawn; the table's when neither has a box, as in a test. Null when no
 * row on the page holds it: a filter, or another page of the table, hides it. The issue panel's own
 * table has rows with keys too, which are no tab stops.
 */
export function rowHolding(node: string): HTMLElement | null {
  const rows = [...document.querySelectorAll<HTMLElement>('[data-row-key][tabindex="0"]')].filter(
    (row) => expand(row.dataset.rowKey!).includes(node)
  );
  return (
    rows.find((row) => row.getClientRects().length > 0) ??
    rows.find((row) => row.tagName === 'TR') ??
    null
  );
}
