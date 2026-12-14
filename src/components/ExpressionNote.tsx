import { Badge, TooltipHelp } from '@sckyzo/cosmos-react';
import { useTimeZone } from '../app/time';
import { useKpiExpression } from '../app/useKpiExpression';
import type { KpiKey } from '../config';
import { historyLine } from './historyLine';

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

/**
 * One help tooltip for a Prometheus tile: the expression behind it and, when the chart reaches
 * back before the measured history, the line about the generated past (`start` and `since` are
 * those of `HistoryNote`).
 */
export function ExpressionHelp({
  kpi,
  start = null,
  since = null,
}: {
  kpi: KpiKey;
  start?: number | null;
  since?: number | null;
}) {
  const { expr, simulated } = useKpiExpression(kpi);
  const timeZone = useTimeZone();
  const expression = simulated
    ? `The demo draws its own data. A real Prometheus would run: ${expr}`
    : `Prometheus expression: ${expr}`;
  const history = historyLine(start, since, timeZone);
  const text = history === null ? expression : `${expression}. ${history}`;
  return <TooltipHelp text={text} labels={{ label: text }} />;
}

/** The badge and the help side by side, for a title or a sparkline. */
export function ExpressionNote({
  kpi,
  start,
  since,
}: {
  kpi: KpiKey;
  start?: number | null;
  since?: number | null;
}) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <SimulatedBadge kpi={kpi} />
      <ExpressionHelp kpi={kpi} start={start} since={since} />
    </span>
  );
}
