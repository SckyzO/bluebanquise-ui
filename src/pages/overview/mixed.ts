// What the charts of the Mixed look draw: a question of its own for each tile.
import type { AlertsHour, Host, Series } from '../../data/model';
import { unitsOf } from '../../data/units';
import { countText } from '../../data/clusterSize';
import type { Row } from '../operations/stages';
import { computeOf, infrastructureOf, type RedRule } from './tileCounts';
import {
  alertCounts,
  computeParts,
  infrastructureParts,
  issueParts,
  type Shape,
  type TilePart,
  type StateTone,
  wordOf,
} from './tileParts';

const HOUR = 3_600_000;

/** `title` is what the pointer on it says. */
export interface Column {
  title: string;
  parts: TilePart[];
}

const totalOf = (parts: readonly TilePart[]): number =>
  parts.reduce((sum, part) => sum + part.value, 0);

/** "30 working, 2 down". */
export const wordsOf = (parts: readonly TilePart[]): string =>
  parts.map(wordOf).join(', ') || 'none';

// ─── The issues by age ───────────────────────────────────────────────────────────

/** An age at the bound of two is in the older one. */
export const AGES = [
  { label: '< 1 h', words: 'Under 1 hour', under: HOUR },
  { label: '1–4 h', words: '1 to 4 hours', under: 4 * HOUR },
  { label: '4–24 h', words: '4 to 24 hours', under: 24 * HOUR },
  { label: '> 1 d', words: 'over a day', under: Infinity },
] as const;

export function ageColumns(rows: readonly Row[], now: number): Column[] {
  const ages = AGES.map((): Row[] => []);
  for (const row of rows) ages[AGES.findIndex(({ under }) => now - row.at < under)]!.push(row);
  return ages.map((aged, i) => {
    const parts = issueParts(aged);
    return { title: `${AGES[i]!.words}: ${wordsOf(parts)}`, parts };
  });
}

/** "Under 1 hour 3, 1 to 4 hours 4, 4 to 24 hours 2, over a day 1" */
export const agesText = (columns: readonly Column[]): string =>
  columns.map(({ parts }, i) => `${AGES[i]!.words} ${countText(totalOf(parts))}`).join(', ');

// ─── The hosts by rack ───────────────────────────────────────────────────────────

/** Above this many racks, a column is an island. */
const MAX_RACKS = 40;
/** Up to this many, it is a host. */
const FEW_RACKS = 2;
/** Above this many hosts, no host has a mark or a column of its own: a tile has not the room. */
export const MAX_MARKS = 200;

interface Place {
  name: string;
  hosts: Host[];
}

const { compare } = new Intl.Collator(undefined, { numeric: true });

function placesOf(hosts: readonly Host[]): { per: string; places: Place[] } {
  const units = unitsOf(hosts);
  if (units.length <= FEW_RACKS && hosts.length <= MAX_MARKS) {
    const places = units.flatMap((unit) => unit.hosts.map((h) => ({ name: h.name, hosts: [h] })));
    return { per: 'host', places };
  }
  if (units.length <= MAX_RACKS) {
    // A run of names is never called a rack.
    const per = units.some((unit) => unit.kind === 'rack') ? 'rack' : 'run of names';
    return { per, places: units };
  }
  const islands = new Map<string, Host[]>();
  for (const host of hosts) {
    const name = host.island ?? host.group;
    const island = islands.get(name);
    if (island === undefined) islands.set(name, [host]);
    else island.push(host);
  }
  return {
    per: hosts.some((h) => h.island !== null) ? 'island' : 'function',
    places: [...islands]
      .sort(([a], [b]) => compare(a, b))
      .map(([name, list]) => ({ name, hosts: list })),
  };
}

/** No unit is looked for: the parts of a column need the counts alone. */
const COUNTS: RedRule = { percent: 100, rack: false, whole: 100 };

/** A column for each rack of `hosts`, cut by what `partsOf` counts, and what a column is. */
function columnsOf(hosts: readonly Host[], partsOf: (hosts: readonly Host[]) => TilePart[]) {
  const { per, places } = placesOf(hosts);
  const columns = places.map((place): Column => {
    const parts = partsOf(place.hosts);
    return { title: `${place.name}: ${wordsOf(parts)}`, parts };
  });
  return { per, columns };
}

/** Of the nodes of Slurm. */
export const computeColumns = (nodes: readonly Host[]) =>
  columnsOf(nodes, (hosts) => computeParts(computeOf(hosts, COUNTS)));

/** Of the hosts that the tile of the infrastructure counts. */
export const infrastructureColumns = (hosts: readonly Host[]) =>
  columnsOf(hosts, (some) => infrastructureParts(infrastructureOf(some, false, COUNTS)));

// ─── A mark a host ───────────────────────────────────────────────────────────────

export interface MarkGroup {
  group: string;
  marks: { title: string; tone: StateTone; shape: Shape }[];
}

/** By function, in the order of the hosts. */
export function hostMarks(hosts: readonly Host[]): MarkGroup[] {
  const groups = new Map<string, MarkGroup>();
  for (const host of hosts) {
    const { tone, shape, label } = infrastructureParts(infrastructureOf([host], false, COUNTS))[0]!;
    const group = groups.get(host.group) ?? { group: host.group, marks: [] };
    group.marks.push({
      title: `${host.name}, ${label === 'OK' ? label : host.fed}`,
      tone: tone as StateTone,
      shape,
    });
    groups.set(host.group, group);
  }
  return [...groups.values()];
}

// ─── The last 24 hours ───────────────────────────────────────────────────────────

/** Whether a source has enough of the day to draw. */
export const hasDay = (points: number): boolean => points >= 2;

/** Null for an hour that nothing is known of. */
export const hourColumns = (hours: readonly AlertsHour[]): (Column | null)[] =>
  hours.map(({ counts }, i) => {
    if (counts === null) return null;
    const ago = hours.length - 1 - i;
    const parts = alertCounts(counts);
    const when = ago === 0 ? 'The last hour' : `${ago} to ${ago + 1} h ago`;
    return { title: `${when}: ${wordsOf(parts)}`, parts };
  });

/** "14 at most, 9 now" */
export function hoursText(columns: readonly (Column | null)[]): string {
  const totals = columns.map((column) => (column === null ? null : totalOf(column.parts)));
  const most = Math.max(0, ...totals.filter((total) => total !== null));
  const now = totals.at(-1) ?? null;
  const last = now === null ? 'none known now' : `${countText(now)} now`;
  return `Alerts that fired in each of the last 24 hours, silenced ones included: ${countText(most)} at most, ${last}`;
}

/** "Running, 98 to 131 over 24 hours. Pending, 20 to 71" */
export function jobsText(running: Series, pending: Series): string {
  const span = ({ points }: Series) => {
    const values = points.map((point) => point.v);
    return `${countText(Math.min(...values))} to ${countText(Math.max(...values))}`;
  };
  return `Running, ${span(running)} over 24 hours. Pending, ${span(pending)}`;
}
