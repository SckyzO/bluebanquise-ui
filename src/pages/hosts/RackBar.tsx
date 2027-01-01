import { NodeStateBar } from '@sckyzo/cosmos-react';
import { useLayerMarks } from '../../components/maps/useRackLines';
import type { RackRow } from './rackRows';

/**
 * The states of the hosts of a rack, in the colors of the map; an empty bar without `counts`.
 * `okLast`: what is wrong starts the bar, for a list of what to look at.
 */
export function RackBar({
  counts,
  okLast = false,
}: {
  counts: RackRow['counts'] | null;
  okLast?: boolean;
}) {
  const { states } = useLayerMarks('fed');
  const ordered = okLast
    ? [...states.filter(({ id }) => id !== 'ok'), ...states.filter(({ id }) => id === 'ok')]
    : states;
  return <NodeStateBar states={ordered} counts={counts ?? {}} labels={{ empty: 'No data yet' }} />;
}
