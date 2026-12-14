import { LineAreaChart } from '@sckyzo/cosmos-charts';
import { Card } from '@sckyzo/cosmos-react';
import { useMemo } from 'react';
import type { Snapshot } from '../../data/model';
import { formatClock, useTimeZone } from '../../app/time';
import { useSnapshot } from '../../data/source';

const selectPower = (s: Snapshot) => s.metrics.clusterPowerW;

const kw = (v: number) => v.toFixed(1);
const axisKw = (v: number) => v.toFixed(0);

export function PowerChart() {
  const power = useSnapshot(selectPower);
  const timeZone = useTimeZone();
  const { categories, data } = useMemo(
    () => ({
      categories: power.points.map((p) => formatClock(p.t, timeZone)),
      data: power.points.map((p) => p.v / 1000),
    }),
    [power, timeZone]
  );
  return (
    <Card padding="none">
      <Card.Header>
        <div className="flex w-full items-baseline justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold">Cluster power</h2>
            <p className="text-sm text-(--color-text-secondary)">
              Sum of the BMC readings in Prometheus, last 30 minutes
            </p>
          </div>
          <p className="text-2xl font-semibold tabular-nums">
            {kw(data.at(-1) ?? 0)} <span className="text-base font-normal">kW</span>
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
          ariaLabel="Cluster power over the last 30 minutes, in kilowatts"
        />
      </Card.Body>
    </Card>
  );
}
