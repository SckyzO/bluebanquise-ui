import type { Intent } from '@sckyzo/cosmos-react';
import {
  Bell,
  CircleCheck,
  CircleX,
  ShieldCheck,
  StickyNote,
  Wrench,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import type { ClusterEvent } from '../data/model';

export { kindLabel } from '../data/eventKinds';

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
  Note: { icon: StickyNote, intent: 'neutral' },
  Firing: { icon: Bell, intent: 'danger' },
  Resolved: { icon: CircleCheck, intent: 'success' },
  AUDIT: { icon: ShieldCheck, intent: 'neutral' },
};
