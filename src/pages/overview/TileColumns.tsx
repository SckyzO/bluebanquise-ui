import { countText } from '../../data/clusterSize';
import type { Column } from './mixed';
import { partLook, STRIPES } from './tileStyle';
import { useTilePreset } from './useTilePreset';

const HEIGHT = 40;
/** The number over a column. */
const NUMBER = 13;
/** The space beside a column, for as many columns as a tile of 150 px still shows. */
const sideOf = (columns: number, gap: number) => {
  if (columns <= 40) return gap / 2;
  return columns <= 60 ? 0.5 : 0;
};

/** The words under a chart of a tile, one at each end of it. */
export function Ends({ start, end }: { start: string; end?: string }) {
  return (
    <span className="text-2xs mt-1 flex justify-between gap-2 text-(--color-text-muted)">
      <span>{start}</span>
      {end !== undefined && <span>{end}</span>}
    </span>
  );
}

/**
 * A column for each, cut by state, on one scale; `whole` gives each the full height, for shares. A
 * null one is a hole, with no line under it. A drawing: the tile says it in words.
 */
export function TileColumns({
  columns,
  whole = false,
  labels,
  gap = 2,
}: {
  columns: readonly (Column | null)[];
  whole?: boolean;
  /** Under each column, whose number is then over it. */
  labels?: readonly string[];
  gap?: number;
}) {
  const preset = useTilePreset();
  const totals = columns.map((c) => c?.parts.reduce((sum, part) => sum + part.value, 0) ?? 0);
  const top = Math.max(1, ...totals);
  const room = HEIGHT - (labels === undefined ? 0 : NUMBER);
  const side = sideOf(columns.length, gap);
  return (
    <span
      aria-hidden="true"
      data-columns
      // The line under the columns ends with the first and the last, not half a space further.
      className="block overflow-clip"
    >
      <span className="flex" style={{ height: HEIGHT, marginInline: -side }}>
        {columns.map((column, i) => (
          <span
            key={i}
            title={column?.title}
            className={`flex min-w-0 flex-1 flex-col justify-end ${column === null ? '' : 'border-b border-gray-200 hover:bg-gray-100 dark:border-gray-700 dark:hover:bg-gray-800'}`}
            style={{ paddingInline: side }}
          >
            {labels !== undefined && totals[i]! > 0 && (
              <span className="text-2xs text-center leading-3 font-semibold text-(--color-text-primary) tabular-nums">
                {countText(totals[i]!)}
              </span>
            )}
            {column !== null && totals[i]! > 0 && (
              <span
                data-column
                className="flex flex-col-reverse gap-px overflow-hidden rounded-t-[2px] forced-color-adjust-none"
                style={{ height: (whole ? 1 : totals[i]! / top) * (room - 1) }}
              >
                {column.parts.map((part) => {
                  const { color, hatched } = partLook(preset, part);
                  return (
                    <span
                      key={part.label}
                      // One node of a rack of 72 still shows.
                      style={{
                        flexGrow: part.value,
                        flexBasis: 0,
                        minHeight: '2px',
                        backgroundColor: color,
                        backgroundImage: hatched ? STRIPES : undefined,
                      }}
                    />
                  );
                })}
              </span>
            )}
          </span>
        ))}
      </span>
      {labels !== undefined && (
        <span className="text-2xs mt-1 flex text-(--color-text-muted)">
          {labels.map((label) => (
            <span key={label} className="min-w-0 flex-1 text-center whitespace-nowrap">
              {label}
            </span>
          ))}
        </span>
      )}
    </span>
  );
}
