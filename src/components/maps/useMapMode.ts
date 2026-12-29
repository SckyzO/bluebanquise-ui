// The view of the map that a page shows, and what the line under its title says of it.
import { useKeptChoice, MAP_CHOICE_KEYS } from '../../app/keptChoice';
import { useRole } from '../../app/role';
import { useConfig } from '../../config';
import { knownFacts } from '../../data/inventoryFacts';
import type { Snapshot } from '../../data/model';
import { useSnapshot } from '../../data/source';
import { SLICE_SIZE } from '../../data/units';
import { mapsSiteKey, offeredModes, startMode, type MapMode } from './modes';

// null before the inventory has answered.
const selectSize = (s: Snapshot) => (s.reads.inventory.asOf === null ? null : s.inventory.length);
const selectRacks = (s: Snapshot) => knownFacts(s.inventory).has('rack');
const selectIslands = (s: Snapshot) => s.inventory.some((h) => h.island !== null);

/** Before the inventory has answered there is no view to choose: the marks, which wait. */
export function useMapMode(place: keyof typeof MAP_CHOICE_KEYS) {
  const { maps } = useConfig();
  const hosts = useSnapshot(selectSize);
  const hasRacks = useSnapshot(selectRacks);
  const modes = hosts === null ? [] : offeredModes(hosts, hasRacks, maps, place);
  const [mode, setMode] = useKeptChoice<MapMode>({
    key: MAP_CHOICE_KEYS[place],
    site: mapsSiteKey(maps),
    offered: modes,
    start: hosts === null ? 'marks' : startMode(hosts, hasRacks, maps, place),
  });
  return { modes, mode, setMode };
}

/**
 * The line under the title of a map, null in Marks, where each page has its own. `toForm`: a click
 * on a rack adds its nodes to a form instead of opening it.
 */
export function useModeSub(mode: MapMode, toForm = false): string | null {
  const { canRead } = useRole();
  const racks = useSnapshot(selectRacks);
  const islands = useSnapshot(selectIslands);
  switch (mode) {
    case 'marks':
      return null;
    case 'hosts':
      // A viewer is given neither the reasons nor the jobs.
      return canRead
        ? 'One tile per host, with why it is out or what it runs'
        : 'One tile per host';
    case 'racks': {
      const tile = `One tile per ${racks ? 'rack' : `${SLICE_SIZE} names`}`;
      return toForm
        ? `${tile}. Click a ${racks ? 'rack' : 'tile'} to add its nodes to the form.`
        : `${tile}. A click opens its nodes`;
    }
    case 'bars': {
      const bar = `One bar per ${islands ? 'island' : 'group'}`;
      return toForm
        ? `${bar}. Click a rack to add its nodes to the form.`
        : `${bar}. A click on a rack opens its nodes`;
    }
  }
}

/** What one click on the map of a form adds to it, or takes out. */
export function useClickAdds(mode: MapMode): string {
  const racks = useSnapshot(selectRacks);
  if (mode !== 'racks' && mode !== 'bars') return 'a node';
  return racks ? 'a rack' : `a slice of ${SLICE_SIZE} names`;
}
