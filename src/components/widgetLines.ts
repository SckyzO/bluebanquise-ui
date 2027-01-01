// The widgets of the Overview by their ids, and where each one goes on its line. Without React:
// `src/config.ts` may read it, and the registry (src/pages/overview/widgets/registry.ts) reads the
// config through its cards.

export type WidgetId = 'load' | 'happened';

/** How many of the four places of a line each one takes. */
export const WIDGET_PLACES: Record<WidgetId, 1 | 2> = { load: 2, happened: 1 };

/** The lines under "What needs someone" and the map, from top to bottom. */
export const WIDGET_LINES: readonly (readonly WidgetId[])[] = [['load', 'happened']];

/** The shares of a row: two places beside one alone are 3 to 2, in line with the map above. */
const sharesOf = (row: readonly number[]) =>
  row.length === 2 && row[0] !== row[1] ? row.map((places) => (places === 2 ? 3 : 2)) : [...row];

/**
 * A line on rows of `perRow` places, in its order: the columns they share, and for each widget
 * whether it has a row of its own.
 */
export function arrange(
  line: readonly number[],
  perRow: 1 | 2 | 4
): { columns: number[]; isAlone: boolean[] } {
  const rows: number[][] = [];
  let left = 0;
  for (const places of line) {
    if (rows.length === 0 || places > left) {
      rows.push([]);
      left = perRow;
    }
    rows.at(-1)!.push(places);
    left -= places;
  }
  const shared = rows.find((row) => row.length > 1);
  return {
    columns: shared === undefined ? [1] : sharesOf(shared),
    isAlone: rows.flatMap((row) => row.map(() => row.length === 1)),
  };
}
