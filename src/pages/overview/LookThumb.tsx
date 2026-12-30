import type { TilesLook } from '../../config';
import { isCompact } from './overviewChoices';
import { TONE_COLOR } from './tileParts';

const { good, free, warn } = TONE_COLOR;

/** The parts of the small bar and of the small ring: where each starts and its share. */
const PARTS = [
  { color: good, from: 0, share: 0.6 },
  { color: free, from: 0.64, share: 0.18 },
  { color: warn, from: 0.86, share: 0.14 },
];

const Bar = ({ x, y, width }: { x: number; y: number; width: number }) =>
  PARTS.map(({ color, from, share }) => (
    <rect
      key={color}
      x={x + from * width}
      y={y}
      width={share * width}
      height="4"
      rx="1"
      style={{ fill: color }}
    />
  ));

function Ring({ x, radius, width }: { x: number; radius: number; width: number }) {
  const length = 2 * Math.PI * radius;
  return PARTS.map(({ color, from, share }) => (
    <circle
      key={color}
      cx={x}
      cy="20"
      r={radius}
      fill="none"
      strokeWidth={width}
      strokeDasharray={`${share * 0.8 * length} ${length}`}
      strokeDashoffset={-from * length}
      transform={`rotate(-90 ${x} 20)`}
      style={{ stroke: color }}
    />
  ));
}

const NUMBER_Y: Record<TilesLook, number> = {
  bars: 9,
  rings: 14,
  mixed: 9,
  'bars-compact': 17.5,
  'rings-compact': 17.5,
};

/** A tile in small: a block for its number, and its chart. A compact one is lower. */
export function LookThumb({ look }: { look: TilesLook }) {
  const [top, height] = isCompact(look) ? [8, 24] : [1, 38];
  return (
    <svg
      viewBox="0 0 60 40"
      width="60"
      height="40"
      aria-hidden="true"
      className="shrink-0 forced-color-adjust-none"
    >
      <rect
        x="1"
        y={top}
        width="58"
        height={height}
        rx="5"
        strokeWidth="1.2"
        className="fill-white stroke-gray-300 dark:fill-gray-900 dark:stroke-gray-600"
      />
      <rect
        x="7"
        y={NUMBER_Y[look]}
        width="17"
        height="5"
        rx="1.5"
        className="fill-gray-700 dark:fill-gray-200"
      />
      {look === 'bars' && <Bar x={7} y={25} width={46} />}
      {look === 'bars-compact' && <Bar x={30} y={18} width={23} />}
      {look === 'rings' && (
        <>
          <rect
            x="7"
            y="23"
            width="12"
            height="2.5"
            rx="1"
            className="fill-gray-300 dark:fill-gray-600"
          />
          <Ring x={41} radius={10} width={5} />
        </>
      )}
      {look === 'rings-compact' && <Ring x={45} radius={6} width={3.6} />}
    </svg>
  );
}
