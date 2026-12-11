import { Badge, type Intent } from '@sckyzo/cosmos-react';
import { CircleCheck, CircleHelp, CircleX, Wrench, type LucideIcon } from 'lucide-react';
import type { PackState } from '../data/wire';

// Status is never color alone: each state has its own word and its own icon.
const STATES: Record<PackState, { label: string; intent: Intent; icon: LucideIcon }> = {
  ok: { label: 'OK', intent: 'success', icon: CircleCheck },
  error: { label: 'Error', intent: 'danger', icon: CircleX },
  maintenance: { label: 'Maintenance', intent: 'info', icon: Wrench },
  unknown: { label: 'Unknown', intent: 'neutral', icon: CircleHelp },
};

export function StateBadge({ state }: { state: PackState }) {
  const { label, intent, icon } = STATES[state];
  return (
    <Badge intent={intent} icon={icon}>
      {label}
    </Badge>
  );
}
