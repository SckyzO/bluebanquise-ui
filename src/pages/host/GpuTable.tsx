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
import { AboveThreshold } from './AboveThreshold';
import { GpuSquare, Toned } from './GpuParts';
import { fixed, GB, gpusInTrouble, gpuTotalsRow, overGpuThreshold, xidText } from './gpus';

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
 * the GPUs' power sum when the BMC answers and the GPUs have a power sample.
 */
export function GpuTable({
  gpus,
  threshold,
  bmcW,
}: {
  gpus: HostGpu[];
  /** The `ssh_check_gpu_nvidia` probe's threshold, in °C: null for none. */
  threshold: number | null;
  /** The node's power from its BMC, in W: undefined when the BMC does not answer. */
  bmcW: number | undefined;
}) {
  const trouble = new Set(gpusInTrouble(gpus, threshold));
  const total = gpuTotalsRow(gpus, bmcW);
  return (
    // The table runs edge to edge in the panel, which draws the border and the corners.
    <div className="[&>div]:rounded-none [&>div]:border-0 [&>div]:bg-transparent">
      <Table density="compact">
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
            const hot = overGpuThreshold(g.temperature, threshold);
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
                    <GpuSquare index={g.index} />
                    <span>{`GPU ${g.index}`}</span>
                    <span className="font-mono text-xs text-(--color-text-secondary)">
                      {g.busId}
                    </span>
                  </span>
                </TableCell>
                <TableCell numeric>
                  <Toned intent={hot ? 'warning' : undefined}>
                    {fixed(g.temperature, 0, ' °C')}
                    {hot && <AboveThreshold level="warning" />}
                  </Toned>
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
                  <Toned
                    intent={g.pcieReplays !== null && g.pcieReplays !== 0 ? 'warning' : undefined}
                  >
                    {fixed(g.pcieReplays, 0, '')}
                  </Toned>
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
              <span>{fixed(total.powerW, 0, ' W')}</span>
              {total.bmcW !== undefined && total.powerW !== null && (
                <span className="ms-2 font-mono text-xs text-(--color-text-secondary)">
                  {`of ${total.bmcW.toFixed(0)} W (BMC)`}
                </span>
              )}
            </TableCell>
            <TableCell />
            <TableCell numeric>{fixed(total.pcieReplays, 0, '')}</TableCell>
            <TableCell numeric>{fixed(total.energyKWh, 2, ' kWh')}</TableCell>
            <TableCell />
          </TableRow>
        </TableFoot>
      </Table>
    </div>
  );
}
