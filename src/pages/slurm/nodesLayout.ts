// How the Slurm page shows the nodes of a small cluster, between the numbers and the jobs.
import { NODES_CHOICE_KEY, useKeptChoice } from '../../app/keptChoice';
import { MAPS_RANGES, useConfig, type Config } from '../../config';
import { sizeClass } from '../../data/clusterSize';
import type { Snapshot } from '../../data/model';
import { useSnapshot } from '../../data/source';

export type NodesView = 'table' | 'tiles' | 'map';

export const NODES_VIEWS: { value: NodesView; label: string }[] = [
  { value: 'table', label: 'Table' },
  { value: 'tiles', label: 'Tiles' },
  { value: 'map', label: 'Map' },
];

/** A row or a tile per node, up to as many hosts as a map may give a tile each. */
export const offeredNodes = (hosts: number): NodesView[] =>
  hosts <= MAPS_RANGES.hostsMax.max ? NODES_VIEWS.map(({ value }) => value) : ['map'];

/** The site's layout where this size offers it, or else the one of the size. */
export function startNodes(
  hosts: number,
  { nodesLayout }: Pick<Config['slurm'], 'nodesLayout'>,
  maps: Config['maps']
): NodesView {
  const asked = offeredNodes(hosts).find((view) => view === nodesLayout);
  if (asked !== undefined) return asked;
  return nodesLayout === 'auto' && sizeClass(hosts, maps) === 'small' ? 'table' : 'map';
}

// null before the inventory has answered.
const selectSize = (s: Snapshot) => (s.reads.inventory.asOf === null ? null : s.inventory.length);

/** The view shown and those to choose from; the map, which waits, before the inventory answers. */
export function useNodesView() {
  const { slurm, maps } = useConfig();
  const hosts = useSnapshot(selectSize);
  const offered: NodesView[] = hosts === null ? ['map'] : offeredNodes(hosts);
  const [view, setView] = useKeptChoice<NodesView>({
    key: NODES_CHOICE_KEY,
    site: `${slurm.nodesLayout}/${maps.hostsMax}`,
    offered,
    start: hosts === null ? 'map' : startNodes(hosts, slurm, maps),
  });
  return { offered, view, setView };
}
