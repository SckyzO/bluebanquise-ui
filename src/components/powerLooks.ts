import type { Intent } from '@sckyzo/cosmos-react';
import { CircleHelp, CircleX, Power, PowerOff, type LucideIcon } from 'lucide-react';
import type { PowerState } from '../data/model';

type Look = { label: string; intent: Intent; icon: LucideIcon; text: string };

// Status is never color alone: every power state has its word and its icon.
export const POWER_LOOKS: Record<PowerState, Look> = {
  on: {
    label: 'On',
    intent: 'success',
    icon: Power,
    text: 'The BMC answers, the host is powered on',
  },
  off: {
    label: 'Off',
    intent: 'neutral',
    icon: PowerOff,
    text: 'The BMC answers, the host is powered off',
  },
  bmc: { label: 'BMC error', intent: 'danger', icon: CircleX, text: 'The BMC does not answer' },
  unknown: {
    label: 'Unknown',
    intent: 'neutral',
    icon: CircleHelp,
    text: 'No answer of the Operation pack',
  },
};
