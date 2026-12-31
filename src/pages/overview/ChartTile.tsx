import { KpiCard, type KpiCardIntent } from '@sckyzo/cosmos-react';
import { ChevronDown, type LucideIcon } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Legend, TileBar } from './TileBar';
import type { TilePart } from './tileParts';
import type { TileState } from './tileStates';
import { ringSize, type TileShape } from './tileRows';
import { TileRing } from './TileRing';

/** On the red of a light theme, the gray of the small words is too pale: Cosmos darkens its own alike. */
const DARKER_MUTED = 'not-dark:[--color-text-muted:var(--color-gray-600)]';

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
 * fills the tile with its color; without it, `intent` colors the number and the border alone.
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
  const isBigRing = shape.look === 'rings' && shape.beside;
  const hasArrow = !shape.legend && parts !== undefined && parts.length > 0;
  return (
    <div className="relative grid min-w-0 grid-cols-1">
      <KpiCard
        label={label}
        // The label wraps before the arrow, not under it.
        labelTrailing={hasArrow ? <span className="w-4" /> : undefined}
        labelTrailingPosition="end"
        icon={shape.icon ? icon : undefined}
        value={value}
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
        intent={state ?? intent}
        variant={state === null ? 'outline' : 'tinted'}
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
        className={`${state === null ? '' : DARKER_MUTED} ${shape.narrow ? 'p-3.5!' : ''} ${shape.small ? '[&_.text-3xl]:text-2xl!' : ''}`}
      />
      {hasArrow && (
        <button
          type="button"
          aria-label={`Numbers of ${name}`}
          aria-expanded={isOpen}
          onClick={() => setIsOpen(!isOpen)}
          className="focus-visible:focus-indicator absolute end-0 top-0 flex size-11 items-center justify-center rounded-2xl text-(--color-text-muted)"
        >
          <ChevronDown
            aria-hidden="true"
            className={`size-4 transition-transform motion-reduce:transition-none ${isOpen ? 'rotate-180' : ''}`}
          />
        </button>
      )}
    </div>
  );
}
