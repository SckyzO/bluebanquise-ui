// The file systems as Prometheus answers the two expressions of `kpis` about them, whatever the site
// has written: the demo runs no PromQL.
import { STORAGE_RANGE_MS, STORAGE_STEP_MS } from '../../data/storage';
import type { PromQueryRangeResponse, PromQueryResponse } from '../../data/wire';
import { storageAt } from '../storage';
import type { World } from '../world';

/** The answer to `kpis.storageUsed` over the 7 days that end at `end`, a point an hour. */
export function storageUsedMatrix(w: World, end: number): PromQueryRangeResponse {
  const times = Array.from(
    { length: STORAGE_RANGE_MS / STORAGE_STEP_MS + 1 },
    (_, i) => end - STORAGE_RANGE_MS + i * STORAGE_STEP_MS
  );
  const result = storageAt(w, end).map(({ mountpoint }, i) => ({
    metric: { mountpoint },
    values: times.map((t): [number, string] => {
      const { size, free } = storageAt(w, t)[i]!;
      return [t / 1000, String(1 - free / size)];
    }),
  }));
  return { status: 'success', data: { resultType: 'matrix', result } };
}

/** The answer to `kpis.storageFree` at `end`. */
export function storageFreeVector(w: World, end: number): PromQueryResponse {
  const result = storageAt(w, end).map(({ mountpoint, free }) => ({
    metric: { mountpoint },
    value: [end / 1000, String(free)] as [number, string],
  }));
  return { status: 'success', data: { resultType: 'vector', result } };
}
