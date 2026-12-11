import { Badge, type Intent } from '@sckyzo/cosmos-react';
import { Ban, Flame, Hourglass, VolumeX, type LucideIcon } from 'lucide-react';
import type { Alert } from '../data/model';

// The state of an alert is a word and an icon, the color only backs them.
const STATES: Record<Alert['state'], { label: string; intent: Intent; icon: LucideIcon }> = {
  firing: { label: 'Firing', intent: 'danger', icon: Flame },
  pending: { label: 'Pending', intent: 'warning', icon: Hourglass },
  silenced: { label: 'Silenced', intent: 'neutral', icon: VolumeX },
  inhibited: { label: 'Inhibited', intent: 'neutral', icon: Ban },
};

export function AlertStateBadge({ state }: { state: Alert['state'] }) {
  const { label, intent, icon } = STATES[state];
  return (
    <Badge intent={intent} icon={icon} appearance="outline">
      {label}
    </Badge>
  );
}
