import { StateMark } from '../../components/StateMark';
import type { CSSProperties } from 'react';
import {
  amountOf,
  spoken,
  TONE_COLOR,
  type Shape,
  type StateTone,
  type TilePart,
} from './tileParts';
import { partLook, STRIPES, toneIntent } from './tileStyle';
import { useTilePreset } from './useTilePreset';

const LOOK = {
  square: {},
  hatched: { fill: 'hatched' },
  diamond: { shape: 'diamond' },
  circle: { shape: 'circle' },
  hollow: { fill: 'hollow', shape: 'circle' },
} as const satisfies Record<Shape, object>;

/** The mark of a state in the style of the reader, in a box of `className`. */
function PartMark({
  tone,
  shape,
  className,
}: {
  tone: StateTone;
  shape: Shape;
  className: string;
}) {
  const preset = useTilePreset();
  const look = partLook(preset, { tone, shape });
  const intent = toneIntent(preset, look.tone as StateTone);
  const mark = (
    <StateMark look={{ intent: intent ?? 'info', ...LOOK[shape] }} className={className} />
  );
  if (intent !== null) return mark;
  // A color that the map does not have takes the place of its blue, on this mark alone.
  return (
    <span
      // The strongest gray could be that of the card, which forced colors replace.
      className={`contents ${look.tone === 'bad' ? 'forced-colors:[--node-grid-info:CanvasText]!' : ''}`}
      style={{ '--node-grid-info': look.color } as CSSProperties}
    >
      {mark}
    </span>
  );
}

export function Mark({ tone, shape }: Pick<TilePart, 'tone' | 'shape'>) {
  if (tone === 'cpu' || tone === 'gpu') {
    return (
      <span
        className="size-2.5 shrink-0 rounded-[3px] forced-color-adjust-none"
        style={{ backgroundColor: TONE_COLOR[tone] }}
      />
    );
  }
  return (
    <PartMark
      tone={tone}
      shape={shape}
      // A diamond fills less of its box: in this one it would pass for a dot.
      className={shape === 'diamond' ? '-m-0.5 size-3.5' : 'size-2.5'}
    />
  );
}

const SMALL_CORNERS = '[&>*]:rounded-[20%]';
const CORNERS: Record<Shape, string> = {
  square: SMALL_CORNERS,
  hatched: SMALL_CORNERS,
  // It fills less of its box, and it is the one to see.
  diamond: `${SMALL_CORNERS} scale-120`,
  circle: '',
  hollow: '',
};

/**
 * The mark of a state, as large as its box. Its corners follow its size: a square of 5 px with those
 * of a larger one would be a dot, the mark of an unknown state.
 */
export const StateLook = ({ tone, shape }: { tone: StateTone; shape: Shape }) => (
  <PartMark tone={tone} shape={shape} className={`size-full ${CORNERS[shape]}`} />
);

const TRACK =
  'flex h-2 overflow-hidden rounded-full bg-gray-100 forced-color-adjust-none dark:bg-gray-800';

const LAYOUT = {
  // 8 px apart, no more: the four states of Compute hold on one line at 2560 px, or the row
  // grows when a rack falls and the page scrolls.
  line: 'flex flex-wrap gap-x-2 gap-y-0.5',
  pairs: 'grid w-fit grid-cols-[auto_auto] gap-x-4',
  column: 'flex flex-col leading-[14px]',
} as const;

/** The words of a chart, each with its mark. A drawing: a screen reader has them said together. */
export function Legend({
  parts,
  layout,
  bare = false,
}: {
  parts: readonly TilePart[];
  layout: keyof typeof LAYOUT;
  /** Without the numbers, which the tile has. */
  bare?: boolean;
}) {
  return (
    <span aria-hidden="true" data-legend className={`text-xs ${LAYOUT[layout]}`}>
      {parts.map((part) => (
        <span key={part.label} className="flex items-center gap-1.5 whitespace-nowrap">
          <Mark tone={part.tone} shape={part.shape} />
          <span className="text-(--color-text-muted)">{part.label}</span>
          {!bare && (
            <span className="font-semibold text-(--color-text-primary) tabular-nums">
              {amountOf(part)}
            </span>
          )}
        </span>
      ))}
    </span>
  );
}

/**
 * A bar cut by state, and its legend under it. A drawing, both: a screen reader has the parts in
 * words, whether the legend shows or not. Spans alone, for a tile that is a link.
 */
export function TileBar({ parts, legend }: { parts: readonly TilePart[]; legend: boolean }) {
  const preset = useTilePreset();
  return (
    <span className="relative block">
      <span aria-hidden="true" data-track className={`${TRACK} gap-0.5`}>
        {parts.map((part) => {
          const { color, hatched } = partLook(preset, part);
          return (
            <span
              key={part.label}
              // One node of 9,856 still shows.
              style={{
                flexGrow: part.value,
                flexBasis: 0,
                minWidth: '3px',
                backgroundColor: color,
                backgroundImage: hatched ? STRIPES : undefined,
              }}
            />
          );
        })}
      </span>
      {legend && parts.length > 0 && (
        <span className="mt-2 block">
          <Legend parts={parts} layout="line" />
        </span>
      )}
      <span className="sr-only">{spoken(parts)}</span>
    </span>
  );
}

/** A share in percent, and what is left of it. The number itself is on the tile. */
export function TileMeter({
  value,
  tone,
  free,
}: {
  value: number;
  tone: 'cpu' | 'gpu';
  free: boolean;
}) {
  return (
    <span className="block">
      <span aria-hidden="true" data-track className={TRACK}>
        <span
          className="rounded-full"
          style={{ width: `${value}%`, backgroundColor: TONE_COLOR[tone] }}
        />
      </span>
      {free && (
        <span className="mt-2 block text-xs text-(--color-text-muted)">{100 - value} % free</span>
      )}
    </span>
  );
}
