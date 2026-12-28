import type { Host } from '../data/model';
import { NOT_RESPONDING } from '../data/slurmLooks';
import type { slurmCellState } from './mapLayers';
import { NodeStateBadge } from './NodeStateBadge';

/**
 * The Slurm state of a node in a cell, `state` as the map says it. Beside it, or under it in a narrow
 * column, "not responding" on a drained node that Slurm no longer hears: it stays Drained, and both
 * matter. The two lines take the room of one, so the row keeps its height.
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
    <span className="-my-2 flex flex-wrap items-center gap-x-2 leading-tight">
      {badge} <span className="text-xs text-(--color-text-secondary)">{NOT_RESPONDING}</span>
    </span>
  );
}
