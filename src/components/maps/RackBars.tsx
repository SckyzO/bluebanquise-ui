// The cluster map as bars: a line per island, its bar cut by state, the counts in words and its
// whole racks by name. The hosts that Slurm does not know have a bar per function group.
import { NodeStateBar } from '@sckyzo/cosmos-react';
import type { Unit } from '../../data/units';
import type { Layer } from '../mapLayers';
import { LineRow } from './LineRow';
import { ALL_WELL, stateWords } from './unitLook';
import {
  useLayerMarks,
  useMarkLines,
  useRackLines,
  useUnitOpener,
  wholeTiles,
  type Line,
} from './useRackLines';
import { WholeRack } from './WholeRack';

// A line that waits has no state to count.
const WAITING = 'No data yet';

function statesOf(line: Line, layer: Layer): string {
  const said = stateWords(line, layer)
    .map((word) => word.text)
    .join(', ');
  return said || ALL_WELL[layer];
}

interface RackBarsProps {
  layer: Layer;
  /** The ids of the only groups to draw. Default: every group of the cluster. */
  groups?: string[];
  /** The names of the hosts picked: a whole rack with all of its own among them is pressed. */
  picked?: ReadonlySet<string>;
  onUnit: (unit: Unit) => void;
}

export function RackBars({ layer, groups, picked, onUnit }: RackBarsProps) {
  const zoneLines = useRackLines(layer, groups, picked);
  const markLines = useMarkLines(layer, groups);
  const { states, marks, waiting } = useLayerMarks(layer);
  const open = useUnitOpener(groups, onUnit);

  return (
    <div className="flex flex-col gap-3">
      {[...zoneLines, ...markLines].map((line) => (
        <LineRow key={line.key} label={line.label} nodes={line.nodes} out={line.out}>
          <div className="flex flex-col gap-1">
            <NodeStateBar states={states} counts={line.counts} labels={{ empty: WAITING }} />
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
              <span className="text-(--color-text-secondary)">
                {waiting ? WAITING : statesOf(line, layer)}
              </span>
              {wholeTiles(line).map((tile) => (
                <WholeRack
                  key={tile.name}
                  tile={tile}
                  layer={layer}
                  look={marks[tile.state]}
                  onOpen={open}
                />
              ))}
            </div>
          </div>
        </LineRow>
      ))}
    </div>
  );
}
