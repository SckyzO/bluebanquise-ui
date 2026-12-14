import { DEFAULT_KPI_EXPRESSIONS, useConfig, type KpiKey } from '../config';
import { useDirector } from './directorContext';

/**
 * The PromQL behind a tile, and whether the simulator stands in for it: only the simulator draws
 * the data itself, and only an expression other than the default is one it does not run.
 */
export function useKpiExpression(key: KpiKey): { expr: string; simulated: boolean } {
  const { kpis } = useConfig();
  const simulated = useDirector() !== null;
  return { expr: kpis[key], simulated: simulated && kpis[key] !== DEFAULT_KPI_EXPRESSIONS[key] };
}
