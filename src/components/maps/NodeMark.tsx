import { useNodeMapStyle } from '../../app/useNodeMapStyle';
import type { PresetId } from '../nodeMapStyle';
import { StateMark } from '../StateMark';
import { DOT_COLORS } from '../styleColors';
import type { Mark } from './TileFace';

// A diamond but in the default style, as on the map (`markerDiamond.ts`).
const ROUND = '-top-0.5 -right-0.5 size-1.5 rounded-full';
const DIAMOND =
  '-top-1 -right-1 size-2 rotate-45 rounded-[1px] border border-(--color-bg-panel) forced-colors:border-[Canvas]';

const shapeOf = (preset: PresetId) => (preset === 'bluebanquise' ? ROUND : DIAMOND);

/** The mark of a node's tile, with the small one of an error that its state hides. */
export function NodeMark({ look, dot }: { look: Mark; dot: boolean }) {
  const { preset } = useNodeMapStyle().style;
  return (
    <span className="relative inline-flex">
      <StateMark look={look} />
      {dot && (
        <span
          className={`absolute bg-red-500 forced-color-adjust-none ${shapeOf(preset)} ${DOT_COLORS[preset]}`}
        />
      )}
    </span>
  );
}
