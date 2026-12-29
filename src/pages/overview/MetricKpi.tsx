import { KpiCard } from '@sckyzo/cosmos-react';
import type { ElementType, ReactNode } from 'react';
import { ExpressionNote } from '../../components/ExpressionNote';
import { RefreshError } from '../../components/RefreshError';
import type { KpiKey } from '../../config';
import type { Tile } from './useTile';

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

/** One metric of Prometheus: the newest value. */
export function MetricKpi({
  label,
  icon,
  kpi,
  tile,
  unit,
  sub,
}: {
  label: string;
  icon?: ElementType;
  kpi: KpiKey;
  tile: Tile;
  unit: string;
  sub: ReactNode;
}) {
  return (
    <KpiCard
      label={label}
      labelTrailing={<ExpressionNote kpi={kpi} />}
      icon={icon}
      loading={tile.pending}
      value={
        tile.valueError !== null
          ? 'No data'
          : tile.last === undefined
            ? '—'
            : `${tile.last.toFixed(1)} ${unit}`
      }
      sub={
        <>
          {tile.valueError !== null ? (
            <Failure title="The query failed" message={tile.valueError} />
          ) : !tile.silent ? (
            sub
          ) : tile.refused ? (
            'No sample'
          ) : (
            'No sample now'
          )}
          <RefreshError error={tile.refreshError} />
        </>
      }
    />
  );
}
