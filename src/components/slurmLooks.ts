import type { Intent } from '@sckyzo/cosmos-react';
import { CircleCheck, CircleX, Cpu, TriangleAlert, type LucideIcon } from 'lucide-react';
import type { SlurmState } from '../data/model';

type Look = { label: string; intent: Intent; icon: LucideIcon; text: string };

// Status is never color alone: every Slurm state has its word and its icon.
export const SLURM_LOOKS: Record<SlurmState, Look> = {
  idle: { label: 'Idle', intent: 'success', icon: CircleCheck, text: 'Idle, ready for jobs' },
  mix: { label: 'Mixed', intent: 'brand', icon: Cpu, text: 'Some CPUs run jobs' },
  alloc: { label: 'Allocated', intent: 'brand', icon: Cpu, text: 'Every CPU runs jobs' },
  drain: {
    label: 'Drained',
    intent: 'warning',
    icon: TriangleAlert,
    text: 'Out of production: no new job starts',
  },
  down: { label: 'Down', intent: 'danger', icon: CircleX, text: 'Down and not responding' },
};
