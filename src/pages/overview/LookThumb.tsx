import type { TilesLook } from '../../config';
import { isCompact } from './overviewChoices';
import { toneColor } from './tileStyle';
import { useTilePreset } from './useTilePreset';

/** The parts of the small bar and of the small ring: where each starts and its share. */
const PARTS = [
  { tone: 'good', from: 0, share: 0.6 },
  { tone: 'free', from: 0.64, share: 0.18 },
  { tone: 'warn', from: 0.86, share: 0.14 },
] as const;

function Bar({ x, y, width }: { x: number; y: number; width: number }) {
  const preset = useTilePreset();
  return PARTS.map(({ tone, from, share }) => (
    <rect
      key={tone}
      x={x + from * width}
      y={y}
      width={share * width}
      height="4"
      rx="1"
      style={{ fill: toneColor(preset, tone) }}
    />
  ));
}

function Ring({ x, radius, width }: { x: number; radius: number; width: number }) {
  const preset = useTilePreset();
  const length = 2 * Math.PI * radius;
  return PARTS.map(({ tone, from, share }) => (
    <circle
      key={tone}
      cx={x}
      cy="20"
      r={radius}
      fill="none"
      strokeWidth={width}
      strokeDasharray={`${share * 0.8 * length} ${length}`}
      strokeDashoffset={-from * length}
      transform={`rotate(-90 ${x} 20)`}
      style={{ stroke: toneColor(preset, tone) }}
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
  const preset = useTilePreset();
  const good = toneColor(preset, 'good');
  const free = toneColor(preset, 'free');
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
        width={look === 'mixed' ? 14 : 17}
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
      {look === 'mixed' && (
        <>
          {[7, 11, 6, 13].map((bar, i) => (
            <rect
              key={bar}
              x={7 + i * 5}
              y={33 - bar}
              width="3.6"
              height={bar}
              rx="0.8"
              style={{ fill: i === 1 ? free : good }}
            />
          ))}
          <path d="M31 28L37 23L43 26L53 18V33H31Z" style={{ fill: good, opacity: 0.2 }} />
          <path
            d="M31 28L37 23L43 26L53 18"
            fill="none"
            strokeWidth="1.8"
            strokeLinejoin="round"
            strokeLinecap="round"
            style={{ stroke: good }}
          />
        </>
      )}
      {look === 'rings-compact' && <Ring x={45} radius={6} width={3.6} />}
    </svg>
  );
}
