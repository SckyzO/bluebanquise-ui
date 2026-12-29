import { SLICE_SIZE } from '../../data/units';
import { LAYER_STATES, STATE_STATUS, type Layer, type StateKey } from '../mapLayers';
import { StateMark } from '../StateMark';
import { TileFace } from './RackTile';
import type { useLayerMarks } from './useRackLines';

const SAMPLE = 'size-5';

/** The key of the tiles. `racks` false: the map is all slices, and says so. */
export function RackLegend({
  layer,
  racks,
  good,
  marks,
  waiting,
}: {
  layer: Layer;
  racks: boolean;
  good: StateKey;
  marks: ReturnType<typeof useLayerMarks>['marks'];
  waiting: boolean;
}) {
  const unit = racks ? 'rack' : `slice of ${SLICE_SIZE} names`;
  const tone = marks[good].intent;
  return (
    <ul
      aria-label={`Legend of the ${racks ? 'racks' : 'slices'}`}
      className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-(--color-text-secondary)"
    >
      {waiting ? (
        <li className="flex items-center gap-1.5">
          <StateMark look={{ intent: 'neutral', shape: 'circle' }} />
          No data yet
        </li>
      ) : (
        <>
          <li className="flex items-center gap-1.5">
            <TileFace mark={null} tone={tone} out={0} className={SAMPLE} />
            {`${racks ? 'Rack' : `Slice of ${SLICE_SIZE} names`} with no node out`}
          </li>
          <li className="flex items-center gap-1.5">
            <TileFace mark={null} tone={tone} out={2} className={SAMPLE} />
            nodes out
          </li>
          <li className="flex items-center gap-1.5">
            <TileFace mark={null} tone="some" out={5} className={SAMPLE} />
            {'10\u00a0% out or more'}
          </li>
          <li>{`Whole ${unit}:`}</li>
          {LAYER_STATES[layer]
            .filter(({ id }) => STATE_STATUS[id] !== 'OK')
            .map(({ id, label }) => (
              <li key={id} className="flex items-center gap-1.5">
                <StateMark look={marks[id]} />
                {label}
              </li>
            ))}
        </>
      )}
    </ul>
  );
}
