// The widgets of the Overview by their ids, and where each one goes on its line. Without React:
// `src/config.ts` reads it, and the registry (src/pages/overview/widgets/registry.ts) reads the
// config through its cards.

interface Info {
  title: string;
  /** How many of the four places of a line it takes. */
  places: 1 | 2;
}

export const WIDGET_INFO = {
  load: { title: 'Load and power', places: 2 },
  happened: { title: 'What happened', places: 1 },
} as const satisfies Record<string, Info>;

export type WidgetId = keyof typeof WIDGET_INFO;

/** The lines under "What needs someone" and the map, from top to bottom. */
export type WidgetLines<Id extends string = WidgetId> = readonly (readonly Id[])[];

const LINE_PLACES = 4;

/** In their order, on as many rows of `perRow` places as they need. One has a row whatever it takes. */
function rowsOf<T>(items: readonly T[], placesOf: (item: T) => number, perRow: number): T[][] {
  const rows: T[][] = [];
  let left = 0;
  for (const item of items) {
    const places = placesOf(item);
    if (rows.length === 0 || places > left) {
      rows.push([]);
      left = perRow;
    }
    rows.at(-1)!.push(item);
    left -= places;
  }
  return rows;
}

/**
 * The lines as somebody wrote them, null for what is not a list of lists of names. What is left out
 * or moved is a fault, in words: the rest stays.
 */
export function readLines<Id extends string>(
  written: unknown,
  info: Readonly<Record<Id, Pick<Info, 'places'>>>
): { lines: WidgetLines<Id>; faults: string[] } | null {
  const isLine = (line: unknown): line is string[] =>
    Array.isArray(line) && line.every((id) => typeof id === 'string');
  if (!Array.isArray(written) || !written.every(isLine)) return null;
  const isKnown = (id: string): id is Id => Object.hasOwn(info, id);
  const faults = new Set<string>();
  const placed = new Set<Id>();
  const lines = written.flatMap((line) => {
    const kept: Id[] = [];
    for (const id of line) {
      if (id === 'map') faults.add('"map" is not a widget, overview.map shows it or not');
      else if (!isKnown(id)) faults.add(`${JSON.stringify(id)} is not a widget`);
      else if (placed.has(id)) faults.add(`"${id}" is there twice`);
      else {
        placed.add(id);
        kept.push(id);
      }
    }
    const cut = rowsOf(kept, (id) => info[id].places, LINE_PLACES);
    if (cut.length > 1) {
      faults.add(`${kept.join(', ')} take more than four places, so the end goes on a new line`);
    }
    return cut;
  });
  return { lines, faults: [...faults] };
}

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
  const rows = rowsOf(line, (places) => places, perRow);
  const shared = rows.find((row) => row.length > 1);
  return {
    columns: shared === undefined ? [1] : sharesOf(shared),
    isAlone: rows.flatMap((row) => row.map(() => row.length === 1)),
  };
}
