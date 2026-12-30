// The rows of the list of alerts, as the keys and the focus find them: the button of a line, or a
// row of a table, whose key is the fingerprint of its alert.

/** What holds the focus of an alert: the closest one to an element is the row it is in. */
export const ROW = '[data-alert-fp], [data-row-key][tabindex="0"]';

export const fpOf = (row: HTMLElement): string | undefined =>
  row.dataset.alertFp ?? row.dataset.rowKey;

/**
 * The rows under `root`, in the order of the page. On a phone a table is there beside its cards,
 * hidden: only what is drawn counts, or all of it when nothing has a box, as in a test.
 */
export function rowsIn(root: ParentNode): HTMLElement[] {
  const all = [...root.querySelectorAll<HTMLElement>(ROW)];
  const drawn = all.filter((row) => row.getClientRects().length > 0);
  return drawn.length > 0 ? drawn : all;
}
