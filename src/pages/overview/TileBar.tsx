import { StateMark } from '../../components/StateMark';
import { countText } from '../../data/clusterSize';
import { spoken, TONE_COLOR, type Shape, type TilePart } from './tileParts';

const INTENT = {
  good: 'success',
  free: 'info',
  warn: 'warning',
  bad: 'danger',
  quiet: 'neutral',
} as const;

const LOOK = {
  square: {},
  hatched: { fill: 'hatched' },
  diamond: { shape: 'diamond' },
  circle: { shape: 'circle' },
  hollow: { fill: 'hollow', shape: 'circle' },
} as const satisfies Record<Shape, object>;

function Mark({ tone, shape }: Pick<TilePart, 'tone' | 'shape'>) {
  if (tone === 'cpu' || tone === 'gpu') {
    return (
      <span
        className="size-2.5 shrink-0 rounded-[3px] forced-color-adjust-none"
        style={{ backgroundColor: TONE_COLOR[tone] }}
      />
    );
  }
  return (
    <StateMark
      look={{ intent: INTENT[tone], ...LOOK[shape] }}
      // A diamond fills less of its box: in this one it would pass for a dot.
      className={shape === 'diamond' ? '-m-0.5 size-3.5' : 'size-2.5'}
    />
  );
}

const TRACK =
  'flex h-2 overflow-hidden rounded-full bg-gray-100 forced-color-adjust-none dark:bg-gray-800';

/**
 * A bar cut by state, and its legend under it. A drawing, both: a screen reader has the parts in
 * words, whether the legend shows or not. Spans alone, for a tile that is a link.
 */
export function TileBar({ parts, legend }: { parts: readonly TilePart[]; legend: boolean }) {
  return (
    <span className="relative block">
      <span aria-hidden="true" data-track className={`${TRACK} gap-0.5`}>
        {parts.map(({ label, value, tone }) => (
          <span
            key={label}
            // One node of 9,856 still shows.
            style={{
              flexGrow: value,
              flexBasis: 0,
              minWidth: '3px',
              backgroundColor: TONE_COLOR[tone],
            }}
          />
        ))}
      </span>
      {legend && parts.length > 0 && (
        // 8 px apart, no more: the four states of Compute hold on one line at 2560 px, or the row
        // grows when a rack falls and the page scrolls.
        <span aria-hidden="true" className="mt-2 flex flex-wrap gap-x-2 gap-y-0.5 text-xs">
          {parts.map(({ label, value, tone, shape }) => (
            <span key={label} className="flex items-center gap-1.5 whitespace-nowrap">
              <Mark tone={tone} shape={shape} />
              <span className="text-(--color-text-muted)">{label}</span>
              <span className="font-semibold text-(--color-text-primary) tabular-nums">
                {countText(value)}
              </span>
            </span>
          ))}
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
