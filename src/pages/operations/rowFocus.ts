// The rows of Now's table, as the focus finds them: Escape on the issue panel gives the focus back
// to the row that holds its node, and a claim to the row that holds the first node it took (R-F3).
// `DataTable` gives no handle on a row (docs/cosmos-ports.md): the Nodes cell names its row's nodes.

/** The attribute of a row's Nodes cell: its nodes, separated by spaces. Node names, never a cause. */
export const ROW_NODES = 'data-row-nodes';

/**
 * The row of Now's table that holds `node`, a tab stop: the table's row, or the card a phone shows
 * in its place, whichever is drawn; the table's when neither has a box, as in a test. Null when no
 * row on the page holds it: a filter, or another page of the table, hides it.
 */
export function rowHolding(node: string): HTMLElement | null {
  const rows = [...document.querySelectorAll<HTMLElement>(`[${ROW_NODES}]`)]
    .filter((cell) => cell.getAttribute(ROW_NODES)!.split(' ').includes(node))
    .map((cell) => cell.closest<HTMLElement>('[tabindex="0"]'))
    .filter((row) => row !== null);
  return (
    rows.find((row) => row.getClientRects().length > 0) ??
    rows.find((row) => row.tagName === 'TR') ??
    null
  );
}
