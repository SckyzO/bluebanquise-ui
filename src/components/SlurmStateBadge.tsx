import type { Host } from '../data/model';
import { NOT_RESPONDING } from '../data/slurmLooks';
import type { slurmCellState } from './mapLayers';
import { NodeStateBadge } from './NodeStateBadge';

/**
 * The Slurm state of a node in a cell, `state` as the map says it. Under it, "not responding" on a
 * drained node that Slurm no longer hears: it stays Drained, and both matter.
 */
export function SlurmStateBadge({
  host,
  state,
}: {
  host: Pick<Host, 'notResponding'>;
  state: ReturnType<typeof slurmCellState>;
}) {
  const badge = <NodeStateBadge layer="slurm" state={state} />;
  if (state !== 'drain' || !host.notResponding) return badge;
  return (
    <span className="inline-flex flex-col items-start leading-tight">
      {badge}{' '}
      <span className="text-xs text-(--color-text-secondary)">{NOT_RESPONDING}</span>
    </span>
  );
}
