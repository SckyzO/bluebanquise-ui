import { useState } from 'react';
import { widgetsWithForms, type WidgetForms } from '../components/widgetLines';

export const PARTITIONS_LAYOUT_KEY = 'bbui.slurm.partitionsLayout';

/** Out of production on the Slurm page: by node or by reason. */
export const OUT_CHOICE_KEY = 'bbui.slurm.outOfProduction';

/** The nodes of a small cluster on the Slurm page: a table, tiles or the map. */
export const NODES_CHOICE_KEY = 'bbui.slurm.nodes';

/** The alerts by name or by cause. */
export const ALERTS_CHOICE_KEY = 'bbui.alerts.groupBy';

/** The view of the map, on each page that has one. */
export const MAP_CHOICE_KEYS = {
  overview: 'bbui.map.overview',
  slurm: 'bbui.map.slurm',
} as const;

/** What "Add widget" and "Display" change on the Overview, one key for each choice. */
export const OVERVIEW_CHOICE_KEYS = {
  look: 'bbui.overview.look',
  cpuGpuTile: 'bbui.overview.cpuGpuTile',
  tilesColor: 'bbui.overview.tilesColor',
  needsRows: 'bbui.overview.needsRows',
  map: 'bbui.overview.map',
  widgets: 'bbui.overview.widgets',
} as const;

/** The form of a widget of the Overview, kept when the widget is taken off. */
export const formChoiceKey = (id: keyof WidgetForms) => `bbui.overview.form.${id}`;

/** What `tilesColor` replaces: no longer read, and still removed with the others. */
const OLD_ALERTS_RED_KEY = 'bbui.overview.alertsRed';

/** Every view whose choice is kept in the browser. "Clear browser data" in Profile removes them. */
export const CHOICE_KEYS: readonly string[] = [
  PARTITIONS_LAYOUT_KEY,
  ...Object.values(MAP_CHOICE_KEYS),
  ...Object.values(OVERVIEW_CHOICE_KEYS),
  ...widgetsWithForms.map(formChoiceKey),
  OLD_ALERTS_RED_KEY,
  OUT_CHOICE_KEY,
  NODES_CHOICE_KEY,
  ALERTS_CHOICE_KEY,
];

/**
 * The view chosen on a page. `site` is what the site's setting looks like: a choice only holds for
 * the setting it was made on. The caller checks that it still knows the view.
 */
export function readChoice(key: string, site: string): string | null {
  let stored: unknown;
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return null;
    stored = JSON.parse(raw);
  } catch {
    // Unreadable storage or corrupt JSON: the choice is a preference, fall back to the site setting.
    return null;
  }
  if (typeof stored !== 'object' || stored === null) return null;
  const choice = stored as { layout?: unknown; site?: unknown };
  return typeof choice.layout === 'string' && choice.site === site ? choice.layout : null;
}

export function keepChoice(key: string, layout: string, site: string): void {
  try {
    localStorage.setItem(key, JSON.stringify({ layout, site }));
  } catch {
    // Blocked or full storage only costs the persistence; it must not break the UI.
  }
}

export function dropChoice(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    // As above: only the persistence is lost.
  }
}

/**
 * The view of a page: the one chosen if it is `offered`, or else `start`. Choosing `start` keeps
 * nothing, so that the view follows it again. A choice not offered stays for when it is. A choice
 * that is no list of views, such as an order, comes with its own check.
 */
export function useKeptChoice<T extends string>({
  key,
  site,
  offered,
  start,
}: {
  key: string;
  site: string;
  offered: readonly T[] | ((choice: string) => choice is T);
  start: T;
}): [T, (next: T) => void] {
  // Held here too: the view changes even when the storage keeps nothing.
  const read = () => ({ key, site, choice: readChoice(key, site) });
  const [held, setHeld] = useState(read);
  let kept = held;
  if (held.key !== key || held.site !== site) {
    kept = read();
    setHeld(kept);
  }
  const choose = (next: T) => {
    if (next === start) dropChoice(key);
    else keepChoice(key, next, site);
    setHeld({ key, site, choice: next === start ? null : next });
  };
  const { choice } = kept;
  const isOffered =
    typeof offered === 'function'
      ? offered
      : (view: string): view is T => offered.some((one) => one === view);
  return [choice !== null && isOffered(choice) ? choice : start, choose];
}
