// The cluster map in the view chosen, with the panel of the rack opened from it.
import { useCallback, useState } from 'react';
import type { Unit } from '../../data/units';
import { DrawerSlot } from '../AppDrawer';
import { ClusterMap } from '../ClusterMap';
import type { Layer } from '../mapLayers';
import { Dots } from './Dots';
import { HostTiles } from './HostTiles';
import type { MapMode } from './modes';
import { RackBars } from './RackBars';
import { RackMap } from './RackMap';
import { RackPanel } from './RackPanel';

interface MapViewProps {
  mode: MapMode;
  layer: Layer;
  /** The ids of the only groups to draw. Default: every group of the cluster. */
  groups?: string[];
  /** The names of the hosts picked, for the tiles of the racks. */
  picked?: ReadonlySet<string>;
  /** Replaces the default click on the mark of a host. */
  onHostClick?: (name: string) => void;
  /** Takes the names of a rack on a click, in place of the panel that opens it. */
  onNodes?: (names: string[]) => void;
}

export function MapView({ mode, layer, groups, picked, onHostClick, onNodes }: MapViewProps) {
  const [unit, setUnit] = useState<Unit | null>(null);
  const close = useCallback(() => setUnit(null), []);
  // A form takes no host that Slurm does not know: the panel keeps them all.
  const onUnit = onNodes
    ? (u: Unit) => {
        const names = u.hosts.filter((h) => h.slurm !== null).map((h) => h.name);
        if (names.length > 0) onNodes(names);
      }
    : setUnit;

  return (
    <>
      {mode === 'marks' && <ClusterMap layer={layer} groups={groups} onHostClick={onHostClick} />}
      {mode === 'hosts' && <HostTiles layer={layer} groups={groups} />}
      {mode === 'racks' && (
        <RackMap layer={layer} groups={groups} picked={picked} onUnit={onUnit} />
      )}
      {mode === 'bars' && (
        <RackBars layer={layer} groups={groups} picked={picked} onUnit={onUnit} />
      )}
      {mode === 'dots' && <Dots layer={layer} groups={groups} picked={picked} onUnit={onUnit} />}
      <DrawerSlot of={unit}>
        {(shown) => <RackPanel unit={shown} layer={layer} onClose={close} />}
      </DrawerSlot>
    </>
  );
}
