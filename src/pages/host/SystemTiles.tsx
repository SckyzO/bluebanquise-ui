import { KpiCard, KpiGrid, RelativeTime } from '@sckyzo/cosmos-react';
import { Bell, Cpu, Power, Shield } from 'lucide-react';
import type { ElementType } from 'react';
import { formatWhen, useTimeZone } from '../../app/time';
import { useNodeMapStyle } from '../../app/useNodeMapStyle';
import type { Layer } from '../../components/mapLayers';
import { markIcon } from '../../components/markIcon';
import { lookOf } from '../../components/nodeMapStyle';
import type { Snapshot } from '../../data/model';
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
 * `systemStates`'; this only draws them.
 */
export function SystemTiles({ input }: { input: HostInput }) {
  const now = useSnapshot(selectNow);
  const timeZone = useTimeZone();
  const { style } = useNodeMapStyle();
  const states = systemStates(input, (t) => formatWhen(t, now, timeZone));
  return (
    <section aria-labelledby="system-tiles-title">
      <h2 id="system-tiles-title" className="sr-only">
        Systems
      </h2>
      <KpiGrid>
        {SYSTEMS.map(({ id, label, icon, layer }) => {
          const state = states[id];
          const Mark = markIcon(lookOf(style, layer, state.mark));
          return (
            <div key={id} role="group" aria-label={label} className="contents">
              <KpiCard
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
                    <span className="text-xs font-normal tracking-normal text-(--color-text-secondary) normal-case">
                      <RelativeTime value={state.at} now={now} />
                    </span>
                  )
                }
                value={
                  <span className="inline-flex items-center gap-2">
                    <Mark className="size-5" />
                    {state.value}
                  </span>
                }
                sub={
                  <>
                    <span className="block text-(--color-text-secondary)">{state.reason}</span>
                    {state.detail !== null && (
                      <span className="block text-xs text-(--color-text-secondary)">
                        {state.detail}
                      </span>
                    )}
                  </>
                }
              />
            </div>
          );
        })}
      </KpiGrid>
    </section>
  );
}
