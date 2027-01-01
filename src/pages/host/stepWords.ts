import type { StepId } from '../../data/production';

/** The title of each step on the way back to production, as the card and the next-step line say it. */
export const STEP_TITLES: Record<StepId, string> = {
  drain: 'Drain it in Slurm',
  record: 'Repair it, then write down what was done',
  probe: 'Probe now: every probe passes',
  ack: 'Acknowledge the error',
  endMaint: 'End maintenance',
  resume: 'Resume in Slurm',
};
