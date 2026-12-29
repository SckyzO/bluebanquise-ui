import type { Intent } from '@sckyzo/cosmos-react';
import { Bell, CircleCheck, CircleX, StickyNote, Wrench, Zap, type LucideIcon } from 'lucide-react';
import type { ClusterEvent } from '../data/model';

export { kindLabel } from '../data/eventKinds';

export type Look = {
  icon: LucideIcon;
  intent: Extract<Intent, 'neutral' | 'info' | 'success' | 'warning' | 'danger'>;
};

/** What someone asked of a pack, and what did not go well. */
export const ACTION_LOOK: Look = { icon: Zap, intent: 'neutral' };
export const FAILED_LOOK: Look = { icon: CircleX, intent: 'danger' };

export const EVENT_LOOKS: Record<ClusterEvent['kind'], Look> = {
  Error: FAILED_LOOK,
  Action: { icon: Zap, intent: 'warning' },
  Acknowledge: { icon: CircleCheck, intent: 'success' },
  MaintenanceStart: { icon: Wrench, intent: 'info' },
  MaintenanceEnd: { icon: Wrench, intent: 'success' },
  Note: { icon: StickyNote, intent: 'neutral' },
  Firing: { icon: Bell, intent: 'danger' },
  Resolved: { icon: CircleCheck, intent: 'success' },
  AUDIT: ACTION_LOOK,
};
