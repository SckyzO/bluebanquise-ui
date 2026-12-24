import { KpiCard } from '@sckyzo/cosmos-react';
import { Sparkline } from '@sckyzo/cosmos-charts';
import { memo, type ElementType, type ReactNode } from 'react';
import { ExpressionNote } from '../../components/ExpressionNote';
import { RefreshError } from '../../components/RefreshError';
import { SparkAxis } from '../../components/SparkAxis';
import type { KpiKey } from '../../config';
import type { Tile } from './useTile';

// The visual of a KPI card sits at the top of a band of one height, so the cards line up. The
// band is the 40 px sparkline and a 20 px line for its axis.
export function KpiVisual({ children }: { children: ReactNode }) {
  return <div className="h-16">{children}</div>;
}

// The sparkline of a tile with its time axis. Nothing while the series has no point (loading, failed).
// The CPU and Power tiles follow the jobs or the clock, so they are drawn at every tick; a sparkline
// only with new points.
export const TileVisual = memo(function TileVisual({
  data,
  points,
  pausedAt,
  label,
  unit,
  ariaLabel,
}: Pick<Tile, 'data' | 'points' | 'pausedAt'> & {
  label: string;
  unit: string;
  ariaLabel: string;
}) {
  return (
    <KpiVisual>
      {data.length > 0 && (
        <>
          <Sparkline
            data={data}
            height={40}
            label={label}
            formatValue={(v) => `${v.toFixed(1)} ${unit}`}
            ariaLabel={ariaLabel}
          />
          <SparkAxis points={points} pausedAt={pausedAt} />
        </>
      )}
    </KpiVisual>
  );
});

/** What a tile says of a first question that failed: that it did, and the sentence of the tool. */
export function Failure({ title, message }: { title: string; message: string }) {
  return (
    <>
      {title}
      <span className="line-clamp-4 text-xs wrap-anywhere" title={message}>
        {message}
      </span>
    </>
  );
}

// One metric of Prometheus: the newest value, and the sparkline of the range unless `spark` is false.
export function MetricKpi({
  label,
  icon,
  kpi,
  tile,
  unit,
  sub,
  spark = true,
}: {
  label: string;
  icon: ElementType;
  kpi: KpiKey;
  tile: Tile;
  unit: string;
  sub: string;
  spark?: boolean;
}) {
  return (
    <KpiCard
      label={label}
      // The line about the generated past is the chart's: a tile with none has no such line.
      labelTrailing={
        <ExpressionNote kpi={kpi} {...(spark && { start: tile.start, since: tile.since })} />
      }
      icon={icon}
      loading={tile.pending}
      value={
        tile.failure !== null
          ? 'No data'
          : tile.last === undefined
            ? '—'
            : `${tile.last.toFixed(1)} ${unit}`
      }
      sub={
        <>
          {tile.failure !== null ? (
            <Failure title="The query failed" message={tile.failure} />
          ) : !tile.silent ? (
            sub
          ) : tile.pausedAt === null ? (
            'No sample now'
          ) : (
            'No sample'
          )}
          <RefreshError error={tile.refreshError} />
        </>
      }
      chart={
        spark ? (
          <TileVisual
            data={tile.data}
            points={tile.points}
            pausedAt={tile.pausedAt}
            label={label}
            unit={unit}
            ariaLabel={`${label}, ${tile.phrase}`}
          />
        ) : undefined
      }
    />
  );
}
