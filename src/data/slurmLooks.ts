import type { SlurmState } from './model';

// The words of each Slurm state; its mark comes from the node map style (NodeStateBadge).
export const SLURM_LOOKS: Record<SlurmState, { label: string; text: string }> = {
  idle: { label: 'Idle', text: 'Idle, ready for jobs' },
  mix: { label: 'Mixed', text: 'Some CPUs run jobs' },
  alloc: { label: 'Allocated', text: 'Every CPU runs jobs' },
  resuming: { label: 'Resuming', text: 'Waiting for its slurmd to answer' },
  drain: { label: 'Drained', text: 'Out of production: no new job starts' },
  down: { label: 'Down', text: 'Down and not responding' },
};

/** Beside Drained, on a node that Slurm no longer hears (`Host.notResponding`). */
export const NOT_RESPONDING = 'not responding';
