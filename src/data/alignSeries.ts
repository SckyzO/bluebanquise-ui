/**
 * Several series on one shared list of times. A time that a series lacks is a hole in its `data`,
 * which Cosmos's `toRows` reads as `undefined` and Recharts draws as a gap.
 */
export function alignSeries(series: readonly { t: number; v: number }[][]): {
  times: number[];
  data: number[][];
} {
  const times = [...new Set(series.flatMap((points) => points.map((p) => p.t)))].sort(
    (a, b) => a - b
  );
  const slot = new Map(times.map((t, i) => [t, i]));
  const data = series.map((points) => {
    const values: number[] = new Array<number>(times.length);
    for (const p of points) values[slot.get(p.t) as number] = p.v;
    return values;
  });
  return { times, data };
}
