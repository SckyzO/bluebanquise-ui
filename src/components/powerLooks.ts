import type { PowerState } from '../data/model';

// What each power state says: its state on the map's power layer, whose badge is NodeStateBadge's,
// and the sentence under that badge.
export const POWER_LOOKS: Record<PowerState, { state: string; text: string }> = {
  on: { state: 'ok', text: 'The BMC answers, the host is powered on' },
  off: { state: 'off', text: 'The BMC answers, the host is powered off' },
  bmc: { state: 'error', text: 'The BMC does not answer' },
  unknown: { state: 'unknown', text: 'No answer of the Operation pack' },
};
