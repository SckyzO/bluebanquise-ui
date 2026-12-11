import type { Intent } from '@sckyzo/cosmos-react';
import { CircleX, Info, TriangleAlert, type LucideIcon } from 'lucide-react';
import type { Alert } from '../data/model';

// Severity is never color alone: each has its own word and its own icon.
export const SEVERITY: Record<
  Alert['severity'],
  { label: string; icon: LucideIcon; intent: Extract<Intent, 'danger' | 'warning' | 'info'> }
> = {
  critical: { label: 'Critical', icon: CircleX, intent: 'danger' },
  warning: { label: 'Warning', icon: TriangleAlert, intent: 'warning' },
  info: { label: 'Info', icon: Info, intent: 'info' },
};
