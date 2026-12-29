// The cluster map by rack: a line per island with a tile per rack, and under the lines the hosts
// that Slurm does not know, one mark each.
import { useState, type FocusEvent, type KeyboardEvent, type MouseEvent } from 'react';
import type { Unit } from '../../data/units';
import { useWindow } from '../table/widths';
import { ClusterMap } from '../ClusterMap';
import type { Layer, StateKey } from '../mapLayers';
import { LineRow } from './LineRow';
import { RackLegend } from './RackLegend';
import { RackTile } from './RackTile';
import type { Tone } from './TileFace';
import { tileAfter } from './tileKeys';
import { WAITING } from './unitLook';
import {
  useLayerMarks,
  useMarkGroups,
  useRackLines,
  useUnitOpener,
  type Line,
} from './useRackLines';

// The state whose color a tile takes when it has nothing to show.
const GOOD: Record<Layer, StateKey> = {
  fed: 'ok',
  sup: 'ok',
  power: 'ok',
  slurm: 'alloc',
  alerts: 'none',
};

const tileOf = (target: EventTarget) =>
  (target as Element).closest<HTMLElement>('button[data-unit]');

// One stop for Tab, with the arrows inside: it stays on the tile left last.
function Tiles({
  line,
  layer,
  good,
  marks,
  some,
  columns,
  onOpen,
}: {
  line: Line;
  layer: Layer;
  good: StateKey;
  marks: ReturnType<typeof useLayerMarks>['marks'];
  some: Tone;
  columns: string;
  onOpen: (name: string) => void;
}) {
  const [left, setLeft] = useState<string | null>(null);
  const stop = line.tiles.some((t) => t.name === left) ? left : line.tiles[0]!.name;

  const onFocus = (e: FocusEvent) => {
    const tile = tileOf(e.target);
    if (tile) setLeft(tile.dataset.unit!);
  };
  const onClick = (e: MouseEvent) => {
    const tile = tileOf(e.target);
    if (tile) onOpen(tile.dataset.unit!);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    // With one of these the key is the browser's: Alt+Left goes back a page.
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const tiles = [...e.currentTarget.querySelectorAll<HTMLElement>('button[data-unit]')];
    const next = tileAfter(tiles, tiles.indexOf(tileOf(e.target)!), e.key);
    if (next === null) return;
    e.preventDefault();
    tiles[next]!.focus();
  };

  return (
    // The buttons inside take the focus and the keys: this only hears them.
    <div
      data-tiles
      className={`grid gap-[3px] ${columns}`}
      onFocus={onFocus}
      onClick={onClick}
      onKeyDown={onKeyDown}
    >
      {line.tiles.map((tile) => (
        <RackTile
          key={tile.name}
          name={tile.name}
          words={tile.words}
          size={tile.size}
          said={tile.said}
          layer={layer}
          good={good}
          mark={tile.look === 'waiting' ? WAITING : tile.state && marks[tile.state]}
          tone={tile.look === 'some' ? some : marks[good].intent}
          out={tile.out}
          pressed={tile.pressed}
          stop={tile.name === stop}
        />
      ))}
    </div>
  );
}

interface RackMapProps {
  layer: Layer;
  /** The ids of the only groups to draw. Default: every group of the cluster. */
  groups?: string[];
  /** The names of the hosts picked: a tile with all of its own among them is pressed. */
  picked?: ReadonlySet<string>;
  onUnit: (unit: Unit) => void;
}

export function RackMap({ layer, groups, picked, onUnit }: RackMapProps) {
  const lines = useRackLines(layer, groups, picked);
  const markGroups = useMarkGroups(groups);
  const { marks, some, waiting } = useLayerMarks(layer);
  const open = useUnitOpener(groups, onUnit);
  const { split } = useWindow();
  // 40 to a line where two columns of cards fit, and in a card wide enough to be alone on its row.
  // Else 12 on a phone, and between them as many of 24 px as fit.
  const columns = split
    ? 'grid-cols-40'
    : 'grid-cols-[repeat(auto-fill,1.5rem)] max-sm:grid-cols-12 @min-[66rem]/racks:grid-cols-40';
  const good = GOOD[layer];
  const racks = lines.some((line) => line.tiles.some((t) => t.kind === 'rack'));

  return (
    <div className="flex flex-col gap-4">
      {lines.length > 0 && (
        <>
          <div className="@container/racks flex flex-col gap-1.5">
            {lines.map((line) => (
              <LineRow key={line.key} label={line.label} nodes={line.nodes} out={line.out}>
                <Tiles
                  line={line}
                  layer={layer}
                  good={good}
                  marks={marks}
                  some={some}
                  columns={columns}
                  onOpen={open}
                />
              </LineRow>
            ))}
          </div>
          <RackLegend
            layer={layer}
            racks={racks}
            good={good}
            marks={marks}
            some={some}
            waiting={waiting}
          />
        </>
      )}
      {markGroups.length > 0 && <ClusterMap layer={layer} groups={markGroups} />}
    </div>
  );
}
