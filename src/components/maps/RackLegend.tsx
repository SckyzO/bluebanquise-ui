import { SLICE_SIZE } from '../../data/units';
import { LAYER_STATES, STATE_STATUS, type Layer, type StateKey } from '../mapLayers';
import { StateMark } from '../StateMark';
import { TileFace, type Tone } from './TileFace';
import { SOME_PERCENT } from './unitLook';
import type { useLayerMarks } from './useRackLines';

/** The key of the tiles. `racks` false: the map is all slices, and says so. */
export function RackLegend({
  layer,
  racks,
  good,
  marks,
  some,
  waiting,
}: {
  layer: Layer;
  racks: boolean;
  good: StateKey;
  marks: ReturnType<typeof useLayerMarks>['marks'];
  waiting: boolean;
  some: Tone;
}) {
  const unit = racks ? 'rack' : `slice of ${SLICE_SIZE} names`;
  const tone = marks[good].intent;
  // The samples are drawings: the words beside them say what they stand for.
  const sample = (of: Tone, out: number) => (
    <span aria-hidden="true">
      <TileFace mark={null} tone={of} out={out} className="size-5" />
    </span>
  );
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
            {sample(tone, 0)}
            {`${racks ? 'Rack' : `Slice of ${SLICE_SIZE} names`} with no node out`}
          </li>
          <li className="flex items-center gap-1.5">
            {sample(tone, 2)}
            nodes out
          </li>
          <li className="flex items-center gap-1.5">
            {sample(some, 5)}
            {`${SOME_PERCENT}\u00a0% out or more`}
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
