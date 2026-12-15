import type { Intent } from '@sckyzo/cosmos-react';
import {
  Bell,
  CircleCheck,
  CircleX,
  ShieldCheck,
  Wrench,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import type { ClusterEvent } from '../data/model';

type Look = {
  icon: LucideIcon;
  intent: Extract<Intent, 'neutral' | 'info' | 'success' | 'warning' | 'danger'>;
};

export const EVENT_LOOKS: Record<ClusterEvent['kind'], Look> = {
  Error: { icon: CircleX, intent: 'danger' },
  Action: { icon: Zap, intent: 'warning' },
  Acknowledge: { icon: CircleCheck, intent: 'success' },
  MaintenanceStart: { icon: Wrench, intent: 'info' },
  MaintenanceEnd: { icon: Wrench, intent: 'success' },
  Firing: { icon: Bell, intent: 'danger' },
  Resolved: { icon: CircleCheck, intent: 'success' },
  AUDIT: { icon: ShieldCheck, intent: 'neutral' },
};

/** A kind in words: "Maintenance Start", and "Audit line" for the audit trail. */
export function kindLabel(kind: ClusterEvent['kind']): string {
  return kind === 'AUDIT' ? 'Audit line' : kind.replace(/([a-z])([A-Z])/g, '$1 $2');
}
