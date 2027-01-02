import { KpiCard, type KpiCardIntent } from '@sckyzo/cosmos-react';
import { ChevronDown, type LucideIcon } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { IconTip } from '../../components/IconTip';
import { Legend, TileBar } from './TileBar';
import type { TilePart } from './tileParts';
import type { TileState } from './tileStates';
import { ringSize, type TileShape } from './tileRows';
import { TileRing } from './TileRing';
import { stateShape, tileFill } from './tileStyle';
import { useTilePreset } from './useTilePreset';

/** On the red of a light theme, the gray of the small words is too pale: Cosmos darkens its own alike. */
const DARKER_MUTED = 'not-dark:[--color-text-muted:var(--color-gray-600)]';

/** A long name wraps beside its shape. Under it, the shape would push the number below the others. */
const SHAPE_BESIDE = '[&_:has(>.uppercase)]:flex-nowrap!';

const PATH = {
  diamond: <path d="M6 0 12 6 6 12 0 6Z" fill="currentColor" />,
  triangle: <path d="M6 1 12 11.5H0Z" fill="currentColor" />,
  check: <path d="m1.5 6.5 3 3 6-7" fill="none" stroke="currentColor" strokeWidth="2" />,
};

/** The state of a tile as a shape beside its name: with this style, a color never says it alone. */
function StateShape({ shape, word, color }: NonNullable<ReturnType<typeof stateShape>>) {
  return (
    <svg
      viewBox="0 0 12 12"
      role="img"
      aria-label={word}
      data-state-shape={shape}
      // Its gray could be that of the card, which forced colors replace.
      className="size-3 shrink-0 forced-color-adjust-none forced-colors:text-[CanvasText]!"
      style={{ color }}
    >
      {PATH[shape]}
    </svg>
  );
}

/** The bar or the ring of a tile, as its look says. */
function PartsChart({
  parts,
  shape,
  legend,
}: {
  parts: readonly TilePart[];
  shape: TileShape;
  legend: boolean;
}) {
  const { look, beside } = shape;
  if (look === 'rings' || look === 'rings-compact') {
    // A large ring beside the number has its words under the sentence.
    const hasWords = legend && !(look === 'rings' && beside);
    const ring = <TileRing parts={parts} size={ringSize(shape)} legend={hasWords} />;
    // With its words, it starts at the same place in every tile, however long they are.
    return beside && hasWords ? <span className="block w-50">{ring}</span> : ring;
  }
  const bar = <TileBar parts={parts} legend={legend} />;
  return beside ? <span className="block min-h-14 w-50">{bar}</span> : bar;
}

/**
 * A number of the Overview with its chart: a `chart` of its own, or the bar or the ring of its
 * `parts`; with neither, no chart. Where the bar has no legend, an arrow opens it: a button beside
 * the link, since a link holds none. `name` is what the arrow names, for a label cut short. `state`
 * is what the tile tells, by its fill, its shape or both as the style of the node map says; without
 * it, `intent` colors the number and the border alone.
 */
export function ChartTile({
  label,
  name = label,
  icon,
  value,
  sub,
  intent,
  state = null,
  href,
  parts,
  chart,
  loading,
  shape,
}: {
  label: string;
  name?: string;
  icon: LucideIcon;
  value: ReactNode;
  sub: ReactNode;
  intent?: KpiCardIntent;
  state?: TileState | null;
  href?: string;
  parts?: readonly TilePart[];
  chart?: ReactNode;
  loading?: boolean;
  shape: TileShape;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const drawn =
    chart ??
    (parts !== undefined && (
      <PartsChart parts={parts} shape={shape} legend={shape.legend || isOpen} />
    ));
  const preset = useTilePreset();
  const fill = tileFill(preset, state, intent);
  const mark = state === null ? null : stateShape(preset, state);
  const hasArrow = !shape.legend && parts !== undefined && parts.length > 0;
  // A narrow tile with no arrow has no room beside a long name: under it, its number would be lower
  // than the others. The shape is then at the end of the line of the number.
  const isBesideNumber = mark !== null && shape.narrow && !hasArrow;
  const nameMark = isBesideNumber ? null : mark;
  const isBigRing = shape.look === 'rings' && shape.beside;
  return (
    <div className="relative grid min-w-0 grid-cols-1">
      <KpiCard
        label={label}
        labelTrailing={
          (nameMark !== null || hasArrow) && (
            <>
              {nameMark !== null && (
                <span className={shape.narrow ? 'flex' : 'ms-1.5 flex'}>
                  <StateShape {...nameMark} />
                </span>
              )}
              {/* The arrow takes 10 px of this room: the shape can come closer than the gap. */}
              {hasArrow && <span className={mark === null ? 'w-4' : '-ms-1.5 w-4'} />}
            </>
          )
        }
        // The label wraps before the arrow, not under it. A wide tile has room for both on a line, and
        // its shape stays beside the name.
        labelTrailingPosition={mark === null || (hasArrow && shape.narrow) ? 'end' : 'inline'}
        icon={shape.icon ? icon : undefined}
        value={
          isBesideNumber ? (
            <span className="flex items-center justify-between gap-2">
              <span>{value}</span>
              <StateShape {...mark} />
            </span>
          ) : (
            value
          )
        }
        // A long host name has no space to break at: it breaks anywhere rather than leave the tile.
        sub={
          <span className="block wrap-anywhere">
            {sub}
            {isBigRing && parts !== undefined && (
              <span className="mt-2 block min-h-8">
                <Legend parts={parts} layout="pairs" />
              </span>
            )}
          </span>
        }
        intent={fill.intent}
        variant={fill.filled ? 'tinted' : 'outline'}
        href={href}
        loading={loading}
        chart={
          shape.look === 'mixed' && drawn ? (
            // The row keeps its height when a chart takes the place of its bar.
            <span className="block min-h-15">{drawn}</span>
          ) : (
            drawn
          )
        }
        chartPosition={shape.beside ? 'end' : 'bottom'}
        className={`${fill.filled ? DARKER_MUTED : ''} ${fill.className} ${nameMark === null ? '' : SHAPE_BESIDE} ${shape.narrow ? 'p-3.5!' : ''} ${shape.small ? '[&_.text-3xl]:text-2xl!' : ''}`}
      />
      {hasArrow && (
        <span className="absolute end-0 top-0">
          <IconTip content={`Numbers of ${name}`}>
            <button
              type="button"
              aria-label={`Numbers of ${name}`}
              aria-expanded={isOpen}
              onClick={() => setIsOpen(!isOpen)}
              className="focus-visible:focus-indicator flex size-11 items-center justify-center rounded-2xl text-(--color-text-muted)"
            >
              <ChevronDown
                aria-hidden="true"
                className={`size-4 transition-transform motion-reduce:transition-none ${isOpen ? 'rotate-180' : ''}`}
              />
            </button>
          </IconTip>
        </span>
      )}
    </div>
  );
}
