import { LineAreaChart } from '@sckyzo/cosmos-charts';
import { Card, ErrorState } from '@sckyzo/cosmos-react';
import { useMemo } from 'react';
import { formatAxis, useTimeZone } from '../../app/time';
import { useTimeRange } from '../../app/timeRangeContext';
import { ExpressionNote } from '../../components/ExpressionNote';
import { RefreshError } from '../../components/RefreshError';
import type { Tile } from './useTile';

const kw = (v: number) => v.toFixed(1);
const axisKw = (v: number) => v.toFixed(0);

export function PowerChart({ tile }: { tile: Tile }) {
  const { rangeMs } = useTimeRange();
  const timeZone = useTimeZone();
  const { points, data, phrase, start, since, error, failure, refreshError, last } = tile;
  const categories = useMemo(
    () => points.map((p) => formatAxis(p.t, rangeMs, timeZone)),
    [points, rangeMs, timeZone]
  );
  return (
    <Card padding="none" className="h-full">
      <Card.Header>
        <div className="flex w-full items-baseline justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-semibold">Cluster power</h2>
              <ExpressionNote kpi="clusterPower" start={start} since={since} />
            </div>
            <p className="text-sm text-(--color-text-secondary)">
              Sum of the BMC readings in Prometheus, {phrase}
            </p>
          </div>
          <p className="text-2xl font-semibold tabular-nums">
            {last === undefined ? '—' : kw(last)} <span className="text-base font-normal">kW</span>
          </p>
        </div>
      </Card.Header>
      <Card.Body>
        <RefreshError error={refreshError} className="mb-2" />
        {/* The curve is there, and the number beside the title is not. */}
        <RefreshError
          error={error === null ? failure : null}
          what="Could not read the power now"
          className="mb-2"
        />
        {error !== null ? (
          <ErrorState compact title="Could not read the cluster power" description={error} />
        ) : (
          <LineAreaChart
            series={[{ name: 'Cluster power (kW)', data }]}
            categories={categories}
            variant="line"
            height={200}
            xTitle={timeZone === 'UTC' ? 'Time (UTC)' : undefined}
            yTitle="kW"
            formatValue={axisKw}
            ariaLabel={`Cluster power over the ${phrase}, in kilowatts`}
          />
        )}
      </Card.Body>
    </Card>
  );
}
