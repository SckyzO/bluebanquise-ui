import { KpiCard, RelativeTime } from '@sckyzo/cosmos-react';
import { Bell, Cpu, Power, Shield } from 'lucide-react';
import type { ElementType } from 'react';
import { formatWhen, useTimeZone } from '../../app/time';
import { useNodeMapStyle } from '../../app/useNodeMapStyle';
import type { Layer } from '../../components/mapLayers';
import { markIcon } from '../../components/markIcon';
import { lookOf } from '../../components/nodeMapStyle';
import type { SlurmJob, Snapshot } from '../../data/model';
import { useSnapshot } from '../../data/source';
import type { HostInput } from '../../data/production';
import { systemStates, type SystemId } from '../../data/systemStates';

const selectNow = (s: Snapshot) => s.now;

const SYSTEMS: readonly { id: SystemId; label: string; icon: ElementType; layer: Layer }[] = [
  { id: 'supervision', label: 'Supervision', icon: Shield, layer: 'sup' },
  { id: 'slurm', label: 'Slurm', icon: Cpu, layer: 'slurm' },
  { id: 'power', label: 'Power', icon: Power, layer: 'power' },
  { id: 'alerts', label: 'Alerts', icon: Bell, layer: 'alerts' },
];

/**
 * The four systems of the host as tiles: Supervision, Slurm, Power and Alerts, each with its
 * state's mark and word, the reason under it and the age of its data. The rules are
 * `systemStates`'; this only draws them. A grid of its own, not `KpiGrid`, which
 * cannot keep the four on one row at 48 rem and in one column on every phone
 * (wiki/develop/cosmos.md): `className` sets its columns. Each tile is a container, and its
 * value takes the size its width allows: each step is the width where `Maintenance`, the longest
 * value, still fits on one line.
 */
export function SystemTiles({
  input,
  running,
  className,
}: {
  input: HostInput;
  /** The host's running jobs, null while nothing has given them. */
  running: SlurmJob[] | null;
  className?: string;
}) {
  const now = useSnapshot(selectNow);
  const timeZone = useTimeZone();
  const { style } = useNodeMapStyle();
  const states = systemStates(input, running, (t) => formatWhen(t, now, timeZone));
  return (
    <section aria-labelledby="system-tiles-title" className="h-full">
      <h2 id="system-tiles-title" className="sr-only">
        Systems
      </h2>
      <div className={`grid gap-4 ${className ?? ''}`}>
        {SYSTEMS.map(({ id, label, icon, layer }) => {
          const state = states[id];
          // A pack the site does not have has no state on its own layer: the dashed square of a host
          // that is no Slurm node says the same.
          const Mark = markIcon(
            state.mark === null ? lookOf(style, 'slurm', 'none') : lookOf(style, layer, state.mark)
          );
          return (
            <div key={id} role="group" aria-label={label} className="@container/tile min-w-0">
              <KpiCard
                // The age goes to the end of the label's row, and under the label where the tile is too
                // narrow for both: `labelTrailingPosition="end-wrap"` takes it there sooner, on one
                // tile of the four at 1440 px (wiki/develop/cosmos.md).
                className="h-full [&>span:first-child>span:first-child]:grow [&>span:first-child>span:first-child]:justify-between"
                label={label}
                icon={icon}
                variant="tinted"
                intent={state.intent}
                href={
                  id === 'alerts'
                    ? `/alerts?q=${encodeURIComponent(input.detail.host.name)}`
                    : undefined
                }
                labelTrailing={
                  state.at === null ? undefined : (
                    <span className="text-xs font-normal tracking-normal text-gray-600 normal-case dark:text-(--color-text-secondary)">
                      <RelativeTime value={state.at} now={now} />
                    </span>
                  )
                }
                value={
                  <span className="inline-flex items-center gap-2 text-base @min-[11.5rem]/tile:text-lg @min-[12.5rem]/tile:text-xl @min-[14rem]/tile:text-2xl @min-[16rem]/tile:text-3xl">
                    <Mark className="size-5" />
                    {state.value}
                  </span>
                }
                sub={
                  <>
                    <span className="block wrap-anywhere text-gray-600 dark:text-(--color-text-secondary)">
                      {state.reason}
                    </span>
                    {state.detail !== null && (
                      <span className="block text-xs text-gray-600 dark:text-(--color-text-secondary)">
                        {state.detail}
                      </span>
                    )}
                  </>
                }
              />
            </div>
          );
        })}
      </div>
    </section>
  );
}
