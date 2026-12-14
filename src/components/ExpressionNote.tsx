import { Badge, TooltipHelp } from '@sckyzo/cosmos-react';
import { useKpiExpression } from '../app/useKpiExpression';
import type { KpiKey } from '../config';

/**
 * "Simulated", when the expression of a tile is not the default and the demo draws the data
 * itself: the numbers are not what that expression would give. Nothing otherwise.
 */
export function SimulatedBadge({ kpi }: { kpi: KpiKey }) {
  const { simulated } = useKpiExpression(kpi);
  return simulated ? (
    <Badge intent="info" size="sm">
      Simulated
    </Badge>
  ) : null;
}

/** The expression behind a Prometheus tile, in a help tooltip. */
export function ExpressionHelp({ kpi }: { kpi: KpiKey }) {
  const { expr, simulated } = useKpiExpression(kpi);
  const text = simulated
    ? `The demo draws its own data. A real Prometheus would run: ${expr}`
    : `Prometheus expression: ${expr}`;
  return <TooltipHelp text={text} labels={{ label: text }} />;
}

/** Both, side by side, for a title. */
export function ExpressionNote({ kpi }: { kpi: KpiKey }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <SimulatedBadge kpi={kpi} />
      <ExpressionHelp kpi={kpi} />
    </span>
  );
}
