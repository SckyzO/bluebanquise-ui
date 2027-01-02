// The parts of the Overview in small, for the drawer that chooses them.
import type { ReactNode } from 'react';
import type { Tone } from '../tileParts';
import { toneColor } from '../tileStyle';
import { useTilePreset } from '../useTilePreset';

const LINES = [0, 1, 2, 3];

const Frame = ({ children }: { children: ReactNode }) => (
  <svg
    viewBox="0 0 49 32"
    aria-hidden="true"
    className="h-9 w-14 shrink-0 rounded-sm border border-gray-200 bg-gray-50 forced-color-adjust-none dark:border-gray-700 dark:bg-gray-900"
  >
    {children}
  </svg>
);

/** A word or two. */
const Words = ({ x, y, width }: { x: number; y: number; width: number }) => (
  <rect x={x} y={y} width={width} height="2" rx="1" fill="currentColor" opacity="0.4" />
);

/** In the style of the node map, as the tiles. */
const useTone = () => {
  const preset = useTilePreset();
  return (tone: Tone) => toneColor(preset, tone);
};

export function NeedsDrawing() {
  const tone = useTone();
  return (
    <Frame>
      {LINES.map((i) => (
        <g key={i}>
          <circle cx="7" cy={7 + i * 6} r="1.6" style={{ fill: tone(i < 2 ? 'bad' : 'warn') }} />
          <Words x={12} y={6 + i * 6} width={30 - i * 3} />
        </g>
      ))}
    </Frame>
  );
}

const MAP_COLUMNS = 8;

export function MapDrawing() {
  const tone = useTone();
  return (
    <Frame>
      {Array.from({ length: 4 * MAP_COLUMNS }, (_, i) => (
        <rect
          key={i}
          x={5 + (i % MAP_COLUMNS) * 5}
          y={6 + Math.floor(i / MAP_COLUMNS) * 5.4}
          width="3.4"
          height="3.4"
          rx="0.8"
          style={{ fill: tone(i === 11 ? 'bad' : i === 20 ? 'warn' : 'good') }}
        />
      ))}
    </Frame>
  );
}

export function AllocatedDrawing() {
  const tone = useTone();
  return (
    <Frame>
      <g fill="none" strokeWidth="1.8">
        <path d="M5 16 12 9l7 3 8-4 8 3 9-4" className="stroke-brand-500" />
        <path d="M5 25 14 22l10 1 10-4 10 1" style={{ stroke: tone('good') }} />
      </g>
    </Frame>
  );
}

export const PowerDrawing = () => (
  <Frame>
    <path d="M5 18 13 12l8 4 8-8 7 5 8-4V27H5Z" className="fill-brand-500" opacity="0.25" />
    <path
      d="M5 18 13 12l8 4 8-8 7 5 8-4"
      fill="none"
      strokeWidth="1.8"
      className="stroke-brand-500"
    />
  </Frame>
);

/** The two above, side by side. */
export function LoadDrawing() {
  const tone = useTone();
  return (
    <Frame>
      <g fill="none" strokeWidth="1.8">
        <path d="M4 15 9 10l5 3 7-4" className="stroke-brand-500" />
        <path d="M4 24 10 21l5 1 6-3" style={{ stroke: tone('good') }} />
        <path d="M28 18 33 12l5 4 7-7" className="stroke-brand-500" />
      </g>
      <path d="M28 18 33 12l5 4 7-7V27H28Z" className="fill-brand-500" opacity="0.25" />
      <path d="M24.5 5V27" stroke="currentColor" strokeWidth="0.6" opacity="0.4" />
    </Frame>
  );
}

export const HappenedDrawing = () => (
  <Frame>
    {LINES.map((i) => (
      <g key={i}>
        <Words x={5} y={6 + i * 6} width={6} />
        <Words x={14} y={6 + i * 6} width={26 - (i % 2) * 7} />
      </g>
    ))}
  </Frame>
);

/** The colors of its card, which say no state. */
export function QueueDrawing() {
  return (
    <Frame>
      {[0, 1, 2].map((i) => (
        <g key={i}>
          <Words x={5} y={7 + i * 8} width={8} />
          <rect
            x={16}
            y={6.5 + i * 8}
            width={18 - i * 5}
            height="3"
            rx="1"
            className="fill-brand-500"
          />
          <rect
            x={35 - i * 5}
            y={6.5 + i * 8}
            width={7 - i}
            height="3"
            rx="1"
            className="fill-amber-500"
          />
        </g>
      ))}
    </Frame>
  );
}

const PLANS = [
  { x: 8, width: 7, color: 'fill-violet-500' },
  { x: 18, width: 9, color: 'fill-brand-500' },
  { x: 32, width: 8, color: 'fill-amber-500' },
];

export const PlansDrawing = () => (
  <Frame>
    {[5, 15, 25, 35].map((x) => (
      <path key={x} d={`M${x} 5V27`} stroke="currentColor" strokeWidth="0.6" opacity="0.3" />
    ))}
    {PLANS.map(({ x, width, color }, i) => (
      <rect key={x} x={x} y={7 + i * 7} width={width} height="4" rx="1" className={color} />
    ))}
  </Frame>
);

const Bar = ({ x, y, width, fill }: { x: number; y: number; width: number; fill: string }) => (
  <rect x={x} y={y} width={width} height="3" rx="1" style={{ fill }} />
);

function MyLines({ count }: { count: number }) {
  const tone = useTone();
  return Array.from({ length: count }, (_, i) => (
    <g key={i}>
      <Bar x={5} y={6.5 + i * 8} width={9} fill={tone(i === 0 ? 'bad' : 'warn')} />
      <Words x={17} y={7 + i * 8} width={26 - i * 5} />
    </g>
  ));
}

function RackLines({ from = 0 }: { from?: number }) {
  const tone = useTone();
  return Array.from({ length: 3 - from }, (_, i) => {
    const bad = 14 - i * 4;
    const y = 6.5 + (from + i) * 8;
    return (
      <g key={i}>
        <Words x={5} y={y + 0.5} width={6} />
        <Bar x={14} y={y} width={bad} fill={tone('bad')} />
        <Bar x={15 + bad} y={y} width={29 - bad} fill={tone('good')} />
      </g>
    );
  });
}

export const MyNodesDrawing = () => (
  <Frame>
    <MyLines count={3} />
  </Frame>
);

export const RacksDrawing = () => (
  <Frame>
    <RackLines />
  </Frame>
);

export const MyNodesAndRacksDrawing = () => (
  <Frame>
    <MyLines count={1} />
    <RackLines from={1} />
  </Frame>
);

export function StorageDrawing() {
  const tone = useTone();
  return (
    <Frame>
      {[35, 26, 17].map((width, i) => (
        <g key={width}>
          <rect
            x="5"
            y={7 + i * 8}
            width="39"
            height="3"
            rx="1"
            fill="currentColor"
            opacity="0.18"
          />
          <rect
            x="5"
            y={7 + i * 8}
            width={width}
            height="3"
            rx="1"
            className={i === 0 ? undefined : 'fill-brand-500'}
            style={i === 0 ? { fill: tone('bad') } : undefined}
          />
        </g>
      ))}
    </Frame>
  );
}
