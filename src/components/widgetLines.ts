// The widgets of the Overview by their ids, and where each one goes on its line. Without React:
// `src/config.ts` reads it, and the registry (src/pages/overview/widgets/registry.ts) reads the
// config through its cards.

interface Info {
  title: string;
  /** How many of the four places of a line it takes. */
  places: 1 | 2;
  /**
   * The ways to draw it, by name, for one that has several. The first is the default: another one
   * in its place changes the page of every site that has written nothing.
   */
  forms?: Readonly<Record<string, string>>;
}

export const WIDGET_INFO = {
  allocated: { title: 'Load', places: 1 },
  power: { title: 'Power', places: 1 },
  load: { title: 'Load and power', places: 2 },
  happened: { title: 'What happened', places: 1 },
  queue: {
    title: 'Slurm queue',
    places: 1,
    forms: { partitions: 'Partitions', reasons: 'Reasons' },
  },
  plans: {
    title: 'Maintenances',
    places: 1,
    forms: { timeline: 'Timeline', list: 'List' },
  },
  mine: { title: 'My nodes', places: 1 },
  racks: { title: 'Rack health', places: 1 },
  'mine-racks': { title: 'Nodes and racks', places: 1 },
  storage: {
    title: 'Storage',
    places: 1,
    forms: { bars: 'Bars', curves: 'Curves' },
  },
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
  info: Places<Id>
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

type WithForms = Readonly<Record<string, Omit<Info, 'title'>>>;

/** A form for each widget that has several. */
export type FormsOf<I extends WithForms> = {
  -readonly [Id in keyof I as I[Id] extends { forms: object } ? Id : never]: I[Id] extends {
    forms: infer Forms;
  }
    ? Extract<keyof Forms, string>
    : never;
};
export type WidgetForms = FormsOf<typeof WIDGET_INFO>;

export const firstForms = <I extends WithForms>(info: I): FormsOf<I> =>
  Object.fromEntries(
    Object.entries(info).flatMap(([id, { forms }]) =>
      forms === undefined ? [] : [[id, Object.keys(forms)[0]!]]
    )
  ) as FormsOf<I>;

export const widgetsWithForms = Object.keys(firstForms(WIDGET_INFO)) as (keyof WidgetForms)[];

/** The forms as somebody wrote them. One at fault is left out, and said in words. */
export function readForms<I extends WithForms>(
  written: Readonly<Record<string, unknown>>,
  info: I
): { forms: Partial<FormsOf<I>>; faults: string[] } {
  const faults: string[] = [];
  const read = Object.entries(written).filter(([id, form]) => {
    const name = JSON.stringify(id);
    const forms = Object.hasOwn(info, id) ? info[id]!.forms : undefined;
    if (!Object.hasOwn(info, id)) faults.push(`${name} is not a widget`);
    else if (forms === undefined) faults.push(`${name} has one form`);
    else if (typeof form === 'string' && Object.hasOwn(forms, form)) return true;
    else faults.push(`${name} is ${Object.keys(forms).join(' or ')}, not ${JSON.stringify(form)}`);
    return false;
  });
  return { forms: Object.fromEntries(read) as Partial<FormsOf<I>>, faults };
}

/** The shares of a row: two places beside one alone are 3 to 2, in line with the map above. */
const sharesOf = (row: readonly number[]) =>
  row.length === 2 && row[0] !== row[1] ? row.map((places) => (places === 2 ? 3 : 2)) : [...row];

/** A widget on its row: it has `share` of the `of` shares of it. */
export interface Cell {
  share: number;
  of: number;
  /** How many widgets the row has. */
  inRow: number;
}

/** The widgets of a line, by the places each takes, on rows of `perRow` places, in their order. */
export const arrange = (line: readonly number[], perRow: 1 | 2 | 4): Cell[] =>
  rowsOf(line, (places) => places, perRow).flatMap((row) => {
    const shares = sharesOf(row);
    const of = shares.reduce((sum, share) => sum + share, 0);
    return shares.map((share) => ({ share, of, inRow: row.length }));
  });

/** Up or down in the drawer: before or after on the page. */
export type Step = -1 | 1;

type Places<Id extends string> = Readonly<Record<Id, Pick<Info, 'places'>>>;

/** How many of its places a line has free. */
export const placesLeft = <Id extends string>(line: readonly Id[], info: Places<Id>): number =>
  LINE_PLACES - line.reduce((sum, id) => sum + info[id].places, 0);

const hasRoom = <Id extends string>(line: readonly Id[], id: Id, info: Places<Id>): boolean =>
  info[id].places <= placesLeft(line, info);

/** A whole line changes place with the one beside it. The same lines when there is none. */
export function moveLine<Id extends string>(
  lines: WidgetLines<Id>,
  at: number,
  by: Step
): WidgetLines<Id> {
  const beside = lines[at + by];
  if (beside === undefined) return lines;
  return lines.map((line, i) => (i === at ? beside : i === at + by ? lines[at]! : line));
}

/**
 * One step of a widget: it changes place with the one beside it, then goes on a line of its own,
 * then joins the next line at its near end, or passes it when it has no room. The same lines when it
 * has nowhere to go. The opposite step goes back.
 */
export function moveWidget<Id extends string>(
  lines: WidgetLines<Id>,
  id: Id,
  by: Step,
  info: Places<Id>
): WidgetLines<Id> {
  const at = lines.findIndex((line) => line.includes(id));
  const line = lines[at]!;
  const rest = line.filter((other) => other !== id);
  const place = line.indexOf(id) + by;
  if (line[place] !== undefined) {
    const moved = [...rest.slice(0, place), id, ...rest.slice(place)];
    return lines.map((other) => (other === line ? moved : other));
  }
  if (rest.length > 0) {
    return lines.flatMap((other) =>
      other !== line ? [other] : by === 1 ? [rest, [id]] : [[id], rest]
    );
  }
  const next = lines[at + by];
  if (next === undefined) return lines;
  if (!hasRoom(next, id, info)) return moveLine(lines, at, by);
  const joined = by === 1 ? [id, ...next] : [...next, id];
  return lines.flatMap((other) => (other === line ? [] : other === next ? [joined] : [other]));
}

/**
 * One step of a widget where each has a row of its own, and a line is nothing to see: it changes
 * place with the widget beside it, whatever their lines. Each line keeps its number of widgets, and
 * the end of one that is then too long goes on a new line. The same lines when there is none beside.
 */
export function swapWidget<Id extends string>(
  lines: WidgetLines<Id>,
  id: Id,
  by: Step,
  info: Places<Id>
): WidgetLines<Id> {
  const order = lines.flat();
  const beside = order[order.indexOf(id) + by];
  if (beside === undefined) return lines;
  return lines.flatMap((line) =>
    rowsOf(
      line.map((one) => (one === id ? beside : one === beside ? id : one)),
      (one) => info[one].places,
      LINE_PLACES
    )
  );
}

/** Whether the last line has room for it. */
export function joinsLast<Id extends string>(
  lines: WidgetLines<Id>,
  id: Id,
  info: Places<Id>
): boolean {
  const last = lines.at(-1);
  return last !== undefined && hasRoom(last, id, info);
}

/** After the others: at the end of the last line, or on a new one when that line has no room. */
export const addWidget = <Id extends string>(
  lines: WidgetLines<Id>,
  id: Id,
  info: Places<Id>
): WidgetLines<Id> =>
  joinsLast(lines, id, info) ? [...lines.slice(0, -1), [...lines.at(-1)!, id]] : [...lines, [id]];

export const takeOff = <Id extends string>(lines: WidgetLines<Id>, id: Id): WidgetLines<Id> =>
  shownLines(lines, (other) => other !== id);

/** The lines with these widgets alone, and no empty one. */
export const shownLines = <Id extends string>(
  lines: WidgetLines<Id>,
  isShown: (id: Id) => boolean
): WidgetLines<Id> => lines.map((line) => line.filter(isShown)).filter((line) => line.length > 0);

/**
 * `shown`, as the reader has changed them, then the widgets of `lines` that are not shown now, so
 * that they are there again when this site or this reader has them.
 */
export const withOthers = <Id extends string>(
  shown: WidgetLines<Id>,
  lines: WidgetLines<Id>,
  isShown: (id: Id) => boolean,
  info: Places<Id>
): WidgetLines<Id> => [
  ...shown,
  ...rowsOf(
    lines.flat().filter((id) => !isShown(id)),
    (id) => info[id].places,
    LINE_PLACES
  ),
];
