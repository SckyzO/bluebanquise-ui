// How the UI names each kind of inventory group, and the colour of its square.
import type { GroupKind } from '../data/model';

export const KIND_LABELS: Record<GroupKind, string> = {
  function: 'Function',
  hardware: 'Hardware',
  os: 'OS',
  custom: 'Custom',
};

export const KIND_SWATCHES: Record<GroupKind, string> = {
  function: 'bg-brand-500',
  hardware: 'bg-cyan-500',
  os: 'bg-violet-500',
  custom: 'bg-gray-400',
};
