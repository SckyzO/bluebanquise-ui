// How the first row of the Overview looks: what the site starts with, and what a person chose
// instead in their browser. The button, the tiles and the list share it.
import { createContext, createElement, useContext, type ReactNode } from 'react';
import { OVERVIEW_CHOICE_KEYS, useKeptChoice } from '../../app/keptChoice';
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
}

interface OverviewChoices extends Chosen {
  set: (next: Partial<Chosen>) => void;
  /** Whether one of them is not the site's. */
  isKept: boolean;
  /** Back to the site's four. */
  forget: () => void;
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
  offered: readonly T[]
) => useKeptChoice({ key: OVERVIEW_CHOICE_KEYS[key], site: start, offered, start });

function useChoices(site: OverviewConfig): OverviewChoices {
  const starts = {
    look: site.tilesLook,
    cpuGpuTile: `${site.cpuGpuTile}`,
    tilesColor: site.tilesColor,
    needsRows: `${site.needsRows}`,
  } as const;
  const [look, setLook] = useChoice('look', starts.look, TILES_LOOKS);
  const [cpuGpuTile, setCpuGpuTile] = useChoice('cpuGpuTile', starts.cpuGpuTile, BOOLEANS);
  const [tilesColor, setTilesColor] = useChoice('tilesColor', starts.tilesColor, TILES_COLORS);
  const [needsRows, setNeedsRows] = useChoice('needsRows', starts.needsRows, ROWS);
  return {
    look,
    cpuGpuTile: cpuGpuTile === 'true',
    tilesColor,
    needsRows: needsRowsOf(needsRows),
    set: (next) => {
      if (next.look !== undefined) setLook(next.look);
      if (next.cpuGpuTile !== undefined) setCpuGpuTile(`${next.cpuGpuTile}`);
      if (next.tilesColor !== undefined) setTilesColor(next.tilesColor);
      if (next.needsRows !== undefined) setNeedsRows(`${next.needsRows}`);
    },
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
