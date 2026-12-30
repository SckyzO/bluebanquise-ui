import { expect, it } from 'vitest';
import { KPI_METRIC } from './kpiMetric';
import { CLUSTER_METRICS } from './range';

// A live site asks for a metric of the cluster by the expression of its tile.
it('has an expression for each metric of the cluster', () => {
  expect(Object.values(KPI_METRIC).sort()).toEqual([...CLUSTER_METRICS].sort());
});
