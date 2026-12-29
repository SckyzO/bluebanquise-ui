// The cluster map as bars: a line per island, its bar cut by state, the counts in words and its
// whole racks by name. The hosts that Slurm does not know have a bar per function group.
import { NodeStateBar } from '@sckyzo/cosmos-react';
import { countText } from '../../data/clusterSize';
import type { Unit } from '../../data/units';
import type { Layer } from '../mapLayers';
import { StateMark } from '../StateMark';
import { LineRow } from './LineRow';
import { unitWords } from './unitLook';
import {
  useLayerMarks,
  useMarkLines,
  useRackLines,
  useUnitOpener,
  type Line,
} from './useRackLines';

// The words of a tile without its name and its size, so that a bar and a tile say a state alike.
function statesOf(line: Line, layer: Layer, waiting: boolean): string {
  if (waiting) return 'No data yet';
  const look = { kind: 'fine', state: null, out: line.out, counts: line.counts } as const;
  return unitWords('', look, layer, line.nodes)
    .split(', ')
    .slice(2)
    .map((said) => said.replace(/^\d+/, (n) => countText(Number(n))))
    .join(', ');
}

interface RackBarsProps {
  layer: Layer;
  /** The ids of the only groups to draw. Default: every group of the cluster. */
  groups?: string[];
  onUnit: (unit: Unit) => void;
}

export function RackBars({ layer, groups, onUnit }: RackBarsProps) {
  const zoneLines = useRackLines(layer, groups);
  const markLines = useMarkLines(layer, groups);
  const { states, marks, waiting } = useLayerMarks(layer);
  const open = useUnitOpener(groups, onUnit);

  return (
    <div className="flex flex-col gap-3">
      {[...zoneLines, ...markLines].map((line) => (
        <LineRow key={line.key} label={line.label} nodes={line.nodes} out={line.out}>
          <div className="flex flex-col gap-1">
            <NodeStateBar states={states} counts={line.counts} />
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
              <span className="text-(--color-text-secondary)">
                {statesOf(line, layer, waiting)}
              </span>
              {line.tiles.map(
                (tile) =>
                  tile.state !== null && (
                    <button
                      key={tile.name}
                      type="button"
                      className="focus-visible:focus-indicator inline-flex cursor-pointer items-center gap-1.5 rounded-xs underline-offset-2 hover:underline"
                      onClick={() => open(tile.name)}
                    >
                      <StateMark look={marks[tile.state]} />
                      {`${tile.kind === 'rack' ? 'rack ' : ''}${tile.name}, whole`}
                    </button>
                  )
              )}
            </div>
          </div>
        </LineRow>
      ))}
    </div>
  );
}
