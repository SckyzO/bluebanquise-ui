// The view of the map that a page shows, and what the line under its title says of it.
import { useCallback } from 'react';
import { useKeptChoice, MAP_CHOICE_KEYS } from '../../app/keptChoice';
import { useRole } from '../../app/role';
import { useConfig } from '../../config';
import { sizeClass } from '../../data/clusterSize';
import { knownFacts } from '../../data/inventoryFacts';
import type { Snapshot } from '../../data/model';
import { holds } from '../../data/normalize/parts';
import { hasSlurm } from '../../data/packs';
import { useSnapshot } from '../../data/source';
import { SLICE_SIZE } from '../../data/units';
import { mapsSiteKey, offeredModes, startMode, type MapMode } from './modes';
import { zonesOf } from './zones';

// null before the inventory has answered.
const selectSize = (s: Snapshot) => (s.reads.inventory.asOf === null ? null : s.inventory.length);
const selectRacks = (s: Snapshot) => knownFacts(s.inventory).has('rack');
const selectIslands = (s: Snapshot) => s.inventory.some((h) => h.island !== null);

// The site has Slurm, which has neither answered nor failed: its nodes are not told from the rest.
const selectSlurmAwaited = (s: Snapshot) => {
  const { asOf, failure } = s.reads.slurmSummary;
  return hasSlurm(s) && asOf === null && !holds(failure);
};

/**
 * `groups`: the ids of the only groups that the page draws, the same array while they are.
 *
 * Before the inventory has answered there is no view to choose: the marks, which wait. The same
 * above a tile per host, while there is no line of racks and Slurm has yet to say: its answer can
 * only add lines.
 */
export function useMapMode(place: keyof typeof MAP_CHOICE_KEYS, groups?: string[]) {
  const { maps } = useConfig();
  const hosts = useSnapshot(selectSize);
  const hasRacks = useSnapshot(selectRacks);
  const selectLines = useCallback(
    (s: Snapshot) => zonesOf(s.hosts, groups).zones.length > 0,
    [groups]
  );
  const hasLines = useSnapshot(selectLines);
  const awaited = useSnapshot(selectSlurmAwaited);
  const known =
    hosts !== null && (hasLines || !awaited || sizeClass(hosts, maps) === 'small') ? hosts : null;
  const modes = known === null ? [] : offeredModes(known, hasRacks, hasLines, maps, place);
  const [mode, setMode] = useKeptChoice<MapMode>({
    key: MAP_CHOICE_KEYS[place],
    site: mapsSiteKey(maps),
    offered: modes,
    start: known === null ? 'marks' : startMode(known, hasRacks, hasLines, maps, place),
  });
  return { modes, mode, setMode };
}

/** What a click on a map opens, where its marks do not say it: null for a tile or a mark per host. */
export function useModeClick(mode: MapMode): string | null {
  const racks = useSnapshot(selectRacks);
  const slice = `slice of ${SLICE_SIZE} names`;
  switch (mode) {
    case 'marks':
    case 'hosts':
      return null;
    case 'racks':
      return 'A click on a tile opens its nodes';
    case 'bars':
      // Only what is whole is a button: a rack, or else a slice of names.
      return `A click on a whole ${racks ? 'rack' : slice} opens its nodes`;
    case 'dots':
      return `A click on a dot opens its ${racks ? 'rack' : slice}`;
  }
}

/**
 * The line under the title of a map, null in Marks, where each page has its own. `toForm`: a click
 * on a rack adds its nodes to a form instead of opening it.
 */
export function useModeSub(mode: MapMode, toForm = false): string | null {
  const { canRead } = useRole();
  const racks = useSnapshot(selectRacks);
  const islands = useSnapshot(selectIslands);
  const click = useModeClick(mode);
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
      const whole = `a whole ${racks ? 'rack' : `slice of ${SLICE_SIZE} names`}`;
      return toForm ? `${bar}. Click ${whole} to add its nodes to the form.` : `${bar}. ${click}`;
    }
    case 'dots': {
      const unit = racks ? 'rack' : `slice of ${SLICE_SIZE} names`;
      return toForm
        ? `One dot per node. Click one to add the nodes of its ${unit} to the form.`
        : `One dot per node. A click on one opens its ${unit}`;
    }
  }
}

/** What one click on the map of a form adds to it, or takes out. */
export function useClickAdds(mode: MapMode): string {
  const racks = useSnapshot(selectRacks);
  if (mode === 'marks' || mode === 'hosts') return 'a node';
  return racks ? 'a rack' : `a slice of ${SLICE_SIZE} names`;
}
