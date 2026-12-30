import { Legend } from './TileBar';
import { RING_GAP, ringSpans, spoken, TONE_COLOR, type TilePart, type Tone } from './tileParts';

const TURN = 360;

/** An arc of `span` degrees, `from` degrees after the top. The box is 100 units wide. */
function Arc({
  radius,
  width,
  from = 0,
  span,
  tone,
}: {
  radius: number;
  width: number;
  from?: number;
  span: number;
  tone: Tone;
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
      style={{ stroke: TONE_COLOR[tone] }}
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
  const spans = ringSpans(parts.map((part) => part.value));
  return (
    <span className={`relative flex items-center ${size < 50 ? 'gap-1.5' : 'gap-3'}`}>
      <svg {...DRAWING} width={size} height={size}>
        {parts.length === 0 && <Track radius={40} width={16} />}
        {parts.map(({ label, tone }, i) => (
          <Arc
            key={label}
            radius={40}
            width={16}
            from={spans.slice(0, i).reduce((sum, span) => sum + span + RING_GAP, 0)}
            span={spans[i]!}
            tone={tone}
          />
        ))}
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
            <Arc radius={radius} width={12} span={(value / 100) * TURN} tone={tone} />
          )}
        </g>
      ))}
    </svg>
  );
}
