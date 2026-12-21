import {
  Badge,
  ProgressBar,
  Table,
  TableBody,
  TableCell,
  TableFoot,
  TableHead,
  TableHeaderCell,
  TableRow,
} from '@sckyzo/cosmos-react';
import type { ReactNode } from 'react';
import type { HostGpu } from '../../data/model';
import { gpuColor, gpusInTrouble, gpuTotalsRow, overGpuThreshold, xidText } from './gpus';

/** GB of 10⁹ bytes, as `nvidia-smi` and the H100's "80GB" say. */
const GB = 1e9;

/** A number with its unit, or a dash for a number with no sample. */
const fixed = (v: number | null, digits: number, unit: string) =>
  v === null ? '—' : `${v.toFixed(digits)}${unit}`;

/** A value in amber when `warn`, as the Metrics charts write a value past their threshold. */
function Warn({ warn, children }: { warn: boolean; children: string }) {
  return (
    <span
      data-intent={warn ? 'warning' : undefined}
      className={warn ? 'text-amber-700 dark:text-amber-400' : undefined}
    >
      {children}
    </span>
  );
}

/** A gauge: a short bar, then its value written out. */
function Bar({
  value,
  max,
  label,
  children,
}: {
  value: number;
  max: number;
  label: string;
  children: ReactNode;
}) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <ProgressBar size="sm" value={value} max={max} aria-label={label} className="w-30" />
      <span className="min-w-23">{children}</span>
    </span>
  );
}

/** Memory used of the capacity, as a bar and `<used> / <capacity> GB`. */
function Memory({
  used,
  capacity,
  label,
}: {
  used: number | null;
  capacity: number | null;
  label: string;
}) {
  if (used === null) return '—';
  if (capacity === null || capacity === 0) return `${(used / GB).toFixed(0)} GB`;
  return (
    <Bar value={used / GB} max={capacity / GB} label={label}>
      {`${(used / GB).toFixed(0)} / ${(capacity / GB).toFixed(0)} GB`}
    </Bar>
  );
}

const HEADERS: [label: string, numeric: boolean][] = [
  ['GPU', false],
  ['Temperature', true],
  ['Memory temp.', true],
  ['Utilization', false],
  ['Memory used', false],
  ['Power', true],
  ['SM clock', true],
  ['PCIe replays', true],
  ['Energy', true],
  ['Last Xid', false],
];

/**
 * The GPUs now, one row per GPU by its index, then their totals. A GPU in trouble (an Xid, or over
 * `threshold`) has the danger tint and a danger bar at its start. The node's BMC power goes beside
 * the GPUs' sum when the BMC answers.
 */
export function GpuTable({
  gpus,
  threshold,
  bmcW,
}: {
  gpus: HostGpu[];
  /** The `gpu_nvidia` probe's threshold, in °C: null for none. */
  threshold: number | null;
  /** The node's power from its BMC, in W: undefined when the BMC does not answer. */
  bmcW: number | undefined;
}) {
  const trouble = new Set(gpusInTrouble(gpus, threshold));
  const total = gpuTotalsRow(gpus, bmcW);
  return (
    // The table runs edge to edge in the panel, which draws the border and the corners.
    <div className="[&>div]:rounded-none [&>div]:border-0 [&>div]:bg-transparent">
      <Table>
        <TableHead>
          <TableRow>
            {HEADERS.map(([label, numeric]) => (
              <TableHeaderCell key={label} numeric={numeric}>
                {label}
              </TableHeaderCell>
            ))}
          </TableRow>
        </TableHead>
        <TableBody>
          {gpus.map((g) => {
            const bad = trouble.has(g.index);
            return (
              <TableRow
                key={g.index}
                data-trouble={bad ? '' : undefined}
                className={bad ? 'bg-red-500/7' : undefined}
              >
                <TableCell
                  // The danger bar at the row's start, over the cell's edge: it takes no room.
                  className={
                    bad
                      ? 'relative before:absolute before:inset-y-0 before:start-0 before:w-0.75 before:bg-red-500'
                      : undefined
                  }
                >
                  <span className="inline-flex items-center gap-2 whitespace-nowrap">
                    <span
                      aria-hidden="true"
                      className="size-2.5 shrink-0 rounded-[3px]"
                      style={{ backgroundColor: gpuColor(g.index) }}
                    />
                    <span>{`GPU ${g.index}`}</span>
                    <span className="font-mono text-xs text-(--color-text-secondary)">
                      {g.busId}
                    </span>
                  </span>
                </TableCell>
                <TableCell numeric>
                  <Warn warn={overGpuThreshold(g.temperature, threshold)}>
                    {fixed(g.temperature, 0, ' °C')}
                  </Warn>
                </TableCell>
                <TableCell numeric>{fixed(g.memoryTemperature, 0, ' °C')}</TableCell>
                <TableCell className="whitespace-nowrap">
                  {g.utilization === null ? (
                    '—'
                  ) : (
                    <Bar value={g.utilization} max={100} label={`GPU ${g.index} utilization`}>
                      {`${g.utilization.toFixed(0)} %`}
                    </Bar>
                  )}
                </TableCell>
                <TableCell className="whitespace-nowrap">
                  <Memory
                    used={g.memoryUsedBytes}
                    capacity={g.memoryCapacityBytes}
                    label={`GPU ${g.index} memory used`}
                  />
                </TableCell>
                <TableCell numeric>{fixed(g.powerW, 0, ' W')}</TableCell>
                <TableCell numeric>{fixed(g.smClockMHz, 0, ' MHz')}</TableCell>
                <TableCell numeric>
                  <Warn warn={g.pcieReplays !== null && g.pcieReplays !== 0}>
                    {fixed(g.pcieReplays, 0, '')}
                  </Warn>
                </TableCell>
                <TableCell numeric>{fixed(g.energyKWh, 2, ' kWh')}</TableCell>
                <TableCell className="whitespace-nowrap">
                  {g.xid === null ? (
                    '—'
                  ) : g.xid === 0 ? (
                    <span className="text-(--color-text-secondary)">None</span>
                  ) : (
                    <Badge intent="danger">{xidText(g.xid)}</Badge>
                  )}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
        <TableFoot>
          <TableRow className="font-normal text-gray-700 dark:text-gray-300">
            <TableCell className="whitespace-nowrap">
              {total.count === 1 ? '1 GPU' : `${total.count} GPUs`}
            </TableCell>
            <TableCell numeric>
              {total.maxTemp === null ? '—' : `max ${total.maxTemp.toFixed(0)} °C`}
            </TableCell>
            <TableCell />
            <TableCell className="whitespace-nowrap">
              {total.avgUtil === null ? (
                '—'
              ) : (
                <Bar value={total.avgUtil} max={100} label="Average utilization">
                  {`avg ${total.avgUtil.toFixed(0)} %`}
                </Bar>
              )}
            </TableCell>
            <TableCell className="whitespace-nowrap">
              <Memory
                used={total.usedBytes}
                capacity={total.capacityBytes}
                label="Memory used of all GPUs"
              />
            </TableCell>
            <TableCell numeric>
              <span>{`${total.powerW.toFixed(0)} W`}</span>
              {total.bmcW !== undefined && (
                <span className="ms-2 font-mono text-xs text-(--color-text-secondary)">
                  {`of ${total.bmcW.toFixed(0)} W (BMC)`}
                </span>
              )}
            </TableCell>
            <TableCell />
            <TableCell numeric>{total.pcieReplays.toFixed(0)}</TableCell>
            <TableCell numeric>{`${total.energyKWh.toFixed(2)} kWh`}</TableCell>
            <TableCell />
          </TableRow>
        </TableFoot>
      </Table>
    </div>
  );
}
