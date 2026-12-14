import { LineAreaChart } from '@sckyzo/cosmos-charts';
import { Card } from '@sckyzo/cosmos-react';
import { useMemo } from 'react';
import { formatAxis, useTimeZone } from '../../app/time';
import { rangePhrase } from '../../app/timeRange';
import { useTimeRange } from '../../app/timeRangeContext';
import { HistoryNote } from '../../components/HistoryNote';
import { useRangeQuery } from '../../data/useRangeQuery';

const kw = (v: number) => v.toFixed(1);
const axisKw = (v: number) => v.toFixed(0);

export function PowerChart({ paused }: { paused: boolean }) {
  const { range, rangeMs } = useTimeRange();
  const { series, start } = useRangeQuery('clusterPowerW', undefined, rangeMs, paused);
  const timeZone = useTimeZone();
  const { categories, data } = useMemo(() => {
    const points = series?.points ?? [];
    return {
      categories: points.map((p) => formatAxis(p.t, rangeMs, timeZone)),
      data: points.map((p) => p.v / 1000),
    };
  }, [series, rangeMs, timeZone]);
  const phrase = rangePhrase(range);
  const last = data.at(-1);
  return (
    <Card padding="none">
      <Card.Header>
        <div className="flex w-full items-baseline justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-semibold">Cluster power</h2>
              <HistoryNote metric="clusterPowerW" start={start} />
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
        <LineAreaChart
          series={[{ name: 'Cluster power (kW)', data }]}
          categories={categories}
          variant="line"
          height={200}
          yTitle="kW"
          formatValue={axisKw}
          ariaLabel={`Cluster power over the ${phrase}, in kilowatts`}
        />
      </Card.Body>
    </Card>
  );
}
