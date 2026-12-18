import { KpiCard, KpiGrid, RelativeTime } from '@sckyzo/cosmos-react';
import { Bell, Cpu, Power, Shield } from 'lucide-react';
import type { ElementType } from 'react';
import { formatWhen, useTimeZone } from '../../app/time';
import { useNodeMapStyle } from '../../app/useNodeMapStyle';
import type { Layer } from '../../components/mapLayers';
import { markIcon } from '../../components/markIcon';
import { lookOf } from '../../components/nodeMapStyle';
import { POWER_LOOKS } from '../../components/powerLooks';
import type { Snapshot } from '../../data/model';
import { useSnapshot } from '../../data/source';
import { SEVERITY_RANK, systemStates, type SystemId } from '../../data/systemStates';
import { isStale, type HostInput } from '../../data/production';

const selectNow = (s: Snapshot) => s.now;

const SYSTEMS: readonly { id: SystemId; label: string; icon: ElementType; layer: Layer }[] = [
  { id: 'supervision', label: 'Supervision', icon: Shield, layer: 'sup' },
  { id: 'slurm', label: 'Slurm', icon: Cpu, layer: 'slurm' },
  { id: 'power', label: 'Power', icon: Power, layer: 'power' },
  { id: 'alerts', label: 'Alerts', icon: Bell, layer: 'alerts' },
];

/** The state of the node map each tile's mark draws, as the State card gave it to its badge. */
function markState(id: SystemId, input: HostInput): string {
  const { host } = input.detail;
  switch (id) {
    case 'supervision':
      return isStale(input, 'supervision') ? 'unknown' : (host.packs.supervision ?? 'unknown');
    case 'slurm':
      if (isStale(input, 'slurm')) return 'unknown';
      return host.slurm ?? 'none';
    case 'power':
      return isStale(input, 'operation') ? 'unknown' : POWER_LOOKS[host.power].state;
    case 'alerts': {
      const worst = input.alerts
        .filter((a) => a.state === 'firing')
        .sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity])[0];
      if (worst === undefined) return 'none';
      return worst.severity === 'critical'
        ? 'error'
        : worst.severity === 'warning'
          ? 'warning'
          : 'none';
    }
  }
}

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
          const Mark = markIcon(lookOf(style, layer, markState(id, input)));
          return (
            <KpiCard
              key={id}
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
                state.at === null ? undefined : <RelativeTime value={state.at} now={now} />
              }
              value={
                <span className="inline-flex items-center gap-2">
                  <Mark className="size-5" />
                  {state.value}
                </span>
              }
              sub={
                <>
                  <span className="block">{state.reason}</span>
                  {state.detail !== null && <span className="block">{state.detail}</span>}
                </>
              }
            />
          );
        })}
      </KpiGrid>
    </section>
  );
}
