import { NodeStateBar } from '@sckyzo/cosmos-react';
import { useLayerMarks } from '../../components/maps/useRackLines';
import type { RackRow } from './rackRows';

/** The states of the hosts of a rack, in the colors of the map; an empty bar without `counts`. */
export function RackBar({ counts }: { counts: RackRow['counts'] | null }) {
  const { states } = useLayerMarks('fed');
  return <NodeStateBar states={states} counts={counts ?? {}} labels={{ empty: 'No data yet' }} />;
}
