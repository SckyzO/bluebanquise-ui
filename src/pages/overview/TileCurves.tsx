import type { Series } from '../../data/model';
import type { Tone } from './tileParts';
import { toneColor } from './tileStyle';
import { useTilePreset } from './useTilePreset';

type Point = Series['points'][number];

/** Longer without a point, and the curve stops: nothing is known of the time between. */
const HOLE_MS = 15 * 60_000;
/** The box of the drawing, which is stretched to the width of the tile. */
const WIDTH = 1000;
const HEIGHT = 40;
/** Room for the line at the top. */
const TOP = 3;

function runsOf(points: readonly Point[]): Point[][] {
  const runs: Point[][] = [];
  for (const point of points) {
    const run = runs.at(-1);
    if (run === undefined || point.t - run.at(-1)!.t > HOLE_MS) runs.push([point]);
    else run.push(point);
  }
  return runs;
}

/**
 * Curves on one scale from zero, from `start` to `end` in ms. A drawing: the tile says it in words.
 */
export function TileCurves({
  lines,
  start,
  end,
}: {
  lines: readonly { tone: Tone; points: readonly Point[] }[];
  start: number;
  end: number;
}) {
  const preset = useTilePreset();
  const most = Math.max(1, ...lines.flatMap(({ points }) => points.map((point) => point.v)));
  const x = (t: number) => ((t - start) / (end - start)) * WIDTH;
  const y = (v: number) => HEIGHT - (v / most) * (HEIGHT - TOP);
  return (
    <span
      aria-hidden="true"
      data-curves
      className="relative block border-b border-gray-200 forced-color-adjust-none dark:border-gray-700"
      style={{ height: HEIGHT }}
    >
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        preserveAspectRatio="none"
        className="block size-full"
      >
        {lines.map(({ tone, points }) =>
          runsOf(points).map((run) => {
            const line = `M${run.map(({ t, v }) => `${x(t).toFixed(1)} ${y(v).toFixed(1)}`).join('L')}`;
            const [first, last] = [x(run[0]!.t), x(run.at(-1)!.t)];
            return (
              <g key={`${tone}${first}`}>
                <path
                  d={`${line}L${last.toFixed(1)} ${HEIGHT}L${first.toFixed(1)} ${HEIGHT}Z`}
                  style={{ fill: toneColor(preset, tone), opacity: 0.14 }}
                />
                <path
                  d={line}
                  fill="none"
                  strokeWidth="2"
                  strokeLinejoin="round"
                  vectorEffect="non-scaling-stroke"
                  style={{ stroke: toneColor(preset, tone) }}
                />
              </g>
            );
          })
        )}
      </svg>
      {lines.map(({ tone, points }) => {
        const last = points.at(-1);
        return (
          last !== undefined && (
            // Not in the drawing, whose circles would be as wide as it is stretched.
            <span
              key={tone}
              className="absolute size-1.25 -translate-1/2 rounded-full"
              style={{
                left: `min(${x(last.t) / (WIDTH / 100)}%, 100% - 2px)`,
                top: y(last.v),
                backgroundColor: toneColor(preset, tone),
              }}
            />
          )
        );
      })}
    </span>
  );
}
