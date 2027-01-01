import { Fragment } from 'react';
import { Legend } from './TileBar';
import { RING_GAP, ringSpans, spoken, TONE_COLOR, type TilePart } from './tileParts';
import { partLook } from './tileStyle';
import { useTilePreset } from './useTilePreset';

const TURN = 360;

/** An arc of `span` degrees, `from` degrees after the top. The box is 100 units wide. */
function Arc({
  radius,
  width,
  from = 0,
  span,
  color,
}: {
  radius: number;
  width: number;
  from?: number;
  span: number;
  color: string;
}) {
  const length = 2 * Math.PI * radius;
  return (
    <circle
      cx="50"
      cy="50"
      r={radius}
      fill="none"
      strokeWidth={width}
      strokeDasharray={`${(span / TURN) * length} ${length}`}
      strokeDashoffset={(-from / TURN) * length}
      style={{ stroke: color }}
    />
  );
}

/** Dark stripes across an arc, 3 units in each 7. */
function Stripes({
  radius,
  width,
  from,
  span,
}: {
  radius: number;
  width: number;
  from: number;
  span: number;
}) {
  const length = 2 * Math.PI * radius;
  const count = Math.max(1, Math.floor(((span / TURN) * length) / 7));
  const dashes = Array.from({ length: count }, () => '3 4').join(' ');
  return (
    <circle
      data-stripes
      cx="50"
      cy="50"
      r={radius}
      fill="none"
      strokeWidth={width}
      strokeDasharray={`0 ${(from / TURN) * length} ${dashes} 0 ${length}`}
      className="stroke-black/60"
    />
  );
}

/** The ring under the arcs: all there is of it with nothing to draw. */
const Track = ({ radius, width }: { radius: number; width: number }) => (
  <circle
    cx="50"
    cy="50"
    r={radius}
    fill="none"
    strokeWidth={width}
    className="stroke-gray-100 dark:stroke-gray-800"
  />
);

const DRAWING = {
  viewBox: '0 0 100 100',
  'aria-hidden': true,
  'data-track': true,
  className: 'shrink-0 -rotate-90 forced-color-adjust-none',
} as const;

/** The parts of a bar around a ring, `legend` beside it. A screen reader has them in words. */
export function TileRing({
  parts,
  size,
  legend = false,
}: {
  parts: readonly TilePart[];
  size: number;
  legend?: boolean;
}) {
  const preset = useTilePreset();
  const spans = ringSpans(parts.map((part) => part.value));
  return (
    <span className={`relative flex items-center ${size < 50 ? 'gap-1.5' : 'gap-3'}`}>
      <svg {...DRAWING} width={size} height={size}>
        {parts.length === 0 && <Track radius={40} width={16} />}
        {parts.map((part, i) => {
          const { color, hatched } = partLook(preset, part);
          const from = spans.slice(0, i).reduce((sum, span) => sum + span + RING_GAP, 0);
          return (
            <Fragment key={part.label}>
              <Arc radius={40} width={16} from={from} span={spans[i]!} color={color} />
              {hatched && <Stripes radius={40} width={16} from={from} span={spans[i]!} />}
            </Fragment>
          );
        })}
      </svg>
      {legend && <Legend parts={parts} layout="column" />}
      <span className="sr-only">{spoken(parts)}</span>
    </span>
  );
}

/** Two shares in percent, the CPUs outside. Null for one that is not known: its ring is empty. */
export function NestedRings({
  cpu,
  gpu,
  size,
}: {
  cpu: number | null;
  gpu: number | null;
  size: number;
}) {
  const rings = [
    { tone: 'cpu', value: cpu, radius: 42 },
    { tone: 'gpu', value: gpu, radius: 26 },
  ] as const;
  return (
    <svg {...DRAWING} width={size} height={size}>
      {rings.map(({ tone, value, radius }) => (
        <g key={tone}>
          <Track radius={radius} width={12} />
          {value !== null && (
            <Arc radius={radius} width={12} span={(value / 100) * TURN} color={TONE_COLOR[tone]} />
          )}
        </g>
      ))}
    </svg>
  );
}
