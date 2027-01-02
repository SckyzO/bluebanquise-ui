import { Badge, ErrorState, ProgressBar } from '@sckyzo/cosmos-react';
import { RefreshError } from '../../components/RefreshError';
import type { HostGpu, InventoryHost, ProbeConfig } from '../../data/model';
import { useGpuNow } from '../../data/useGpuQuery';
import { CURRENT_RANGE_MS } from '../../data/useRangeQuery';
import { AboveThreshold } from './AboveThreshold';
import { GpuSquare, Toned } from './GpuParts';
import {
  fixed,
  GB,
  gpuTempThreshold,
  hasXid,
  hostHasGpus,
  modelsText,
  overGpuThreshold,
} from './gpus';
import { CardMeta, OverviewCard } from './OverviewCard';
import { SectionLink } from './SectionLink';
import { SECTION_ICONS } from './sections';

/**
 * A gauge of a line: the bar takes what its value leaves of the column. Under 28 rem of the card,
 * where six columns have no room for bars, the value alone.
 */
function Gauge({
  value,
  max,
  label,
  children,
}: {
  value: number;
  /** The bar's end, in the unit of `value`: null for none known, and no bar. */
  max: number | null;
  label: string;
  children: string;
}) {
  return (
    <span className="flex items-center gap-2.5">
      {max !== null && max > 0 && (
        <span className="hidden min-w-0 flex-1 @md:block">
          <ProgressBar size="sm" value={value} max={max} aria-label={label} />
        </span>
      )}
      <span className="text-xs text-gray-700 @md:w-16 @md:shrink-0 dark:text-gray-300">
        {children}
      </span>
    </span>
  );
}

/** From this many GPUs on, the lines are tighter: eight take little more room than six would. */
const MANY = 5;

/** One GPU now: its name, temperature, utilization, memory used, power and last Xid. */
function Line({
  gpu: g,
  threshold,
  tight,
}: {
  gpu: HostGpu;
  threshold: number | null;
  tight: boolean;
}) {
  const xidIntent = hasXid(g) ? 'danger' : undefined;
  const hot = overGpuThreshold(g.temperature, threshold);
  const used = g.memoryUsedBytes;
  const capacity = g.memoryCapacityBytes;
  return (
    <li
      className={`col-span-full grid grid-cols-subgrid items-center border-t border-(--color-border) whitespace-nowrap first:border-t-0 ${
        tight ? 'h-7' : 'py-2.25'
      }`}
    >
      <span className="flex items-center gap-2">
        <GpuSquare index={g.index} />
        <Toned intent={xidIntent}>{`GPU ${g.index}`}</Toned>
      </span>
      <Toned intent={hot ? 'warning' : undefined}>
        {fixed(g.temperature, 0, ' °C')}
        {hot && <AboveThreshold level="warning" />}
      </Toned>
      {g.utilization === null ? (
        <span>—</span>
      ) : (
        <Gauge value={g.utilization} max={100} label={`GPU ${g.index} utilization`}>
          {`${g.utilization.toFixed(0)} %`}
        </Gauge>
      )}
      {used === null ? (
        <span>—</span>
      ) : (
        <Gauge
          value={used / GB}
          max={capacity === null ? null : capacity / GB}
          label={`GPU ${g.index} memory used`}
        >
          {`${(used / GB).toFixed(0)} GB`}
        </Gauge>
      )}
      <Toned intent={xidIntent}>{fixed(g.powerW, 0, ' W')}</Toned>
      <span>
        {g.xid === null ? (
          '—'
        ) : xidIntent === undefined ? (
          <span className="text-(--color-text-secondary)">no Xid</span>
        ) : (
          <Badge intent="danger">{`Xid ${g.xid}`}</Badge>
        )}
      </span>
    </li>
  );
}

/**
 * The GPUs of a host on its Overview: one line per GPU now, as dcgm-exporter gives it, with a
 * danger label in the head for each GPU with an Xid, and the link to the GPUs section. Nothing for
 * a host with no GPU.
 */
export function GpusCard({
  host,
  inventory,
  config,
  paused,
}: {
  host: string;
  inventory: InventoryHost;
  config: ProbeConfig | null;
  paused: boolean;
}) {
  const now = useGpuNow(host, CURRENT_RANGE_MS, paused);
  if (!hostHasGpus(inventory.gpus, now.value)) return null;
  const gpus = now.value ?? [];
  const threshold = gpuTempThreshold(config);
  // Until the GPUs answer, the models the inventory lists, as the GPUs section's sub line.
  const models = now.value === null ? (inventory.gpus ?? []) : gpus.map((g) => g.model);
  const meta = [modelsText(models, true), 'dcgm-exporter, now'].filter((p) => p !== '').join(' · ');
  return (
    <OverviewCard
      title="GPUs"
      icon={SECTION_ICONS.gpus}
      meta={
        <>
          <CardMeta>{meta}</CardMeta>
          {gpus.filter(hasXid).map((g) => (
            <Badge key={g.index} intent="danger">{`GPU ${g.index}: Xid ${g.xid}`}</Badge>
          ))}
        </>
      }
      action={<SectionLink section="gpus">GPUs</SectionLink>}
    >
      {/* What failed, nothing before the first answer, the exporter's silence, or the GPUs. */}
      {now.value !== null && <RefreshError error={now.error} className="mb-1" />}
      {now.value === null ? (
        now.error !== null && (
          <ErrorState compact title="Could not read the GPUs" description={now.error} />
        )
      ) : gpus.length === 0 ? (
        <p className="text-sm text-(--color-text-secondary)">
          {`No answer from dcgm-exporter on ${host}: the GPUs have no numbers now.`}
        </p>
      ) : (
        // Six columns shared by every line (a subgrid): where the card has room, four have a set
        // width and the two gauges share the rest; where it has not, each takes its content's.
        <div className="@container">
          <ul className="grid grid-cols-[minmax(auto,4.625rem)_minmax(auto,5.75rem)_minmax(min-content,1fr)_minmax(min-content,1fr)_minmax(auto,4.5rem)_minmax(auto,5.75rem)] gap-x-2 text-sm @md:gap-x-3">
            {gpus.map((g) => (
              <Line key={g.index} gpu={g} threshold={threshold} tight={gpus.length >= MANY} />
            ))}
          </ul>
        </div>
      )}
    </OverviewCard>
  );
}
