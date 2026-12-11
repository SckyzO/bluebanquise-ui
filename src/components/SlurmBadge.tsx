import { Badge } from '@sckyzo/cosmos-react';
import type { SlurmState } from '../data/model';
import { SLURM_LOOKS } from './slurmLooks';

export function SlurmBadge({ state }: { state: SlurmState }) {
  const { label, intent, icon } = SLURM_LOOKS[state];
  return (
    <Badge intent={intent} icon={icon}>
      {label}
    </Badge>
  );
}
