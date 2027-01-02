// What the Overview has and how it looks: what the site starts with, and what a person chose instead
// in their browser. The drawers of "Add widget" and "Display" share it with the page.
import { createContext, createElement, useContext, useMemo, type ReactNode } from 'react';
import { formChoiceKey, OVERVIEW_CHOICE_KEYS, useKeptChoice } from '../../app/keptChoice';
import {
  readLines,
  WIDGET_INFO,
  type WidgetForms,
  type WidgetLines,
} from '../../components/widgetLines';
import {
  NEEDS_ROWS,
  needsRowsOf,
  TILES_COLORS,
  TILES_LOOKS,
  useConfig,
  type NeedsRows,
  type OverviewConfig,
  type TilesColor,
  type TilesLook,
} from '../../config';

interface Chosen {
  look: TilesLook;
  cpuGpuTile: boolean;
  tilesColor: TilesColor;
  needsRows: NeedsRows;
  map: boolean;
  /** With those that this site or this reader does not have. */
  widgets: WidgetLines;
}
interface Drawn {
  /** Those of the widgets that are not on the page too. */
  forms: WidgetForms;
}

/** What one drawer changes. */
interface Kept {
  /** Whether one of its choices is not the site's. */
  isKept: boolean;
  /** Back to the site's, all of them. */
  forget: () => void;
}

type Placed = Pick<Chosen, 'map' | 'widgets'>;

/** What the drawer of the widgets shows, and where it writes: this browser, or the draft of Settings. */
export interface WidgetChoices extends Placed, Drawn {
  set: (next: Partial<Placed> & { forms?: Partial<WidgetForms> }) => void;
  /** The widgets, their lines and their forms, and the map. */
  ofWidgets: Kept;
}

interface OverviewChoices extends Chosen, WidgetChoices {
  set: (next: Partial<Chosen> & { forms?: Partial<WidgetForms> }) => void;
  /** How the tiles and the list look. */
  ofLook: Kept;
}

const BOOLEANS = ['true', 'false'] as const;
const ROWS = NEEDS_ROWS.map((n) => `${n}` as const);

/** Lower tiles, with their chart beside the number, and none for the CPUs and the GPUs. */
export const isCompact = (look: TilesLook): boolean =>
  look === 'bars-compact' || look === 'rings-compact';

/** Whether the tile of the CPUs and the GPUs is there, on a site with Slurm. A phone has one look. */
export const hasCpuGpuTile = (
  { look, cpuGpuTile }: Pick<Chosen, 'look' | 'cpuGpuTile'>,
  phone: boolean
): boolean => cpuGpuTile && (phone || !isCompact(look));

/** A choice holds for the site's value it was made against, and is dropped when it is that value. */
const useChoice = <T extends string>(
  key: keyof typeof OVERVIEW_CHOICE_KEYS,
  start: T,
  offered: Parameters<typeof useKeptChoice<T>>[0]['offered']
) => useKeptChoice({ key: OVERVIEW_CHOICE_KEYS[key], site: start, offered, start });

function useForm<Id extends keyof WidgetForms>(id: Id, site: WidgetForms) {
  const start: string = site[id];
  const [form, choose] = useKeptChoice({
    key: formChoiceKey(id),
    site: start,
    offered: Object.keys(WIDGET_INFO[id].forms),
    start,
  });
  return { form: form as WidgetForms[Id], isKept: form !== start, start: site[id], choose };
}

/** The lines kept as text, null for what is no lines. */
function linesIn(text: string): WidgetLines | null {
  try {
    return readLines(JSON.parse(text), WIDGET_INFO)?.lines ?? null;
  } catch {
    // Not written by this page: the site's lines are there instead.
    return null;
  }
}
const isLines = (text: string): text is string => linesIn(text) !== null;

function useChoices(site: OverviewConfig): OverviewChoices {
  const starts = {
    look: site.tilesLook,
    cpuGpuTile: `${site.cpuGpuTile}`,
    tilesColor: site.tilesColor,
    needsRows: `${site.needsRows}`,
    map: `${site.map}`,
    widgets: JSON.stringify(site.widgets),
  } as const;
  const [look, setLook] = useChoice('look', starts.look, TILES_LOOKS);
  const [cpuGpuTile, setCpuGpuTile] = useChoice('cpuGpuTile', starts.cpuGpuTile, BOOLEANS);
  const [tilesColor, setTilesColor] = useChoice('tilesColor', starts.tilesColor, TILES_COLORS);
  const [needsRows, setNeedsRows] = useChoice('needsRows', starts.needsRows, ROWS);
  const [map, setMap] = useChoice('map', starts.map, BOOLEANS);
  const [written, setWidgets] = useChoice<string>('widgets', starts.widgets, isLines);
  const forms = {
    queue: useForm('queue', site.forms),
    plans: useForm('plans', site.forms),
    storage: useForm('storage', site.forms),
  };
  const widgets = useMemo(() => linesIn(written) ?? [], [written]);
  return {
    look,
    cpuGpuTile: cpuGpuTile === 'true',
    tilesColor,
    needsRows: needsRowsOf(needsRows),
    map: map === 'true',
    widgets,
    forms: {
      queue: forms.queue.form,
      plans: forms.plans.form,
      storage: forms.storage.form,
    },
    set: (next) => {
      if (next.look !== undefined) setLook(next.look);
      if (next.cpuGpuTile !== undefined) setCpuGpuTile(`${next.cpuGpuTile}`);
      if (next.tilesColor !== undefined) setTilesColor(next.tilesColor);
      if (next.needsRows !== undefined) setNeedsRows(`${next.needsRows}`);
      if (next.map !== undefined) setMap(`${next.map}`);
      if (next.widgets !== undefined) setWidgets(JSON.stringify(next.widgets));
      for (const [id, form] of Object.entries(next.forms ?? {})) {
        forms[id as keyof WidgetForms].choose(form);
      }
    },
    ofLook: {
      isKept:
        look !== starts.look ||
        cpuGpuTile !== starts.cpuGpuTile ||
        tilesColor !== starts.tilesColor ||
        needsRows !== starts.needsRows,
      forget: () => {
        setLook(starts.look);
        setCpuGpuTile(starts.cpuGpuTile);
        setTilesColor(starts.tilesColor);
        setNeedsRows(starts.needsRows);
      },
    },
    ofWidgets: {
      isKept:
        map !== starts.map ||
        JSON.stringify(widgets) !== starts.widgets ||
        Object.values(forms).some((one) => one.isKept),
      forget: () => {
        setMap(starts.map);
        setWidgets(starts.widgets);
        for (const { choose, start } of Object.values(forms)) choose(start);
      },
    },
  };
}

const OverviewChoicesContext = createContext<OverviewChoices | null>(null);

export function OverviewChoicesProvider({ children }: { children?: ReactNode }) {
  const choices = useChoices(useConfig().overview);
  return createElement(OverviewChoicesContext, { value: choices }, children);
}

export function useOverviewChoices(): OverviewChoices {
  const choices = useContext(OverviewChoicesContext);
  if (choices === null) throw new Error('useOverviewChoices needs an OverviewChoicesProvider');
  return choices;
}
