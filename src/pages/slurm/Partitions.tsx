import { useMemo } from 'react';
import { legend, stateClass } from '../../components/mapLayers';
import { Panel } from '../../components/Panel';
import type { Snapshot } from '../../data/model';
import { useSnapshot } from '../../data/source';
import { PARTITIONS } from './stats';

const wholeSnapshot = (s: Snapshot) => s;

/** Nodes of each partition by Slurm state: the bar, and under it each state in words. */
export function Partitions() {
  const snapshot = useSnapshot(wholeSnapshot);
  const parts = useMemo(
    () =>
      PARTITIONS.map(({ name, group }) => {
        const hosts = snapshot.hosts.filter((h) => h.group === group && h.slurm !== null);
        return {
          name,
          nodes: hosts.length,
          states: legend('slurm', snapshot, hosts).filter((e) => e.key !== 'none'),
        };
      }),
    [snapshot]
  );
  return (
    <Panel title="Partitions" sub="Nodes by Slurm state" fill>
      <div className="flex flex-col gap-5">
        {parts.map(({ name, nodes, states }) => (
          <section key={name} aria-label={`Partition ${name}`}>
            <p className="mb-2 text-sm">
              <b className="font-mono">{name}</b>{' '}
              <span className="text-(--color-text-secondary)">· {nodes} nodes</span>
            </p>
            <div
              role="img"
              aria-label={states.map((e) => `${e.label} ${e.count}`).join(', ')}
              className="flex h-3 gap-0.5 overflow-hidden rounded-full"
            >
              {states
                .filter((e) => e.count > 0)
                .map((e) => (
                  <div key={e.key} className={stateClass(e.key)} style={{ flexGrow: e.count }} />
                ))}
            </div>
            <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
              {states.map((e) => (
                <li key={e.key} className="inline-flex items-center gap-1.5">
                  <span aria-hidden className={`size-3 rounded-[3px] ${stateClass(e.key)}`} />
                  {e.label} <b>{e.count}</b>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Panel>
  );
}
