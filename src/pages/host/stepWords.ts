import type { ProductionStep, StepId } from './production';

const STEP_TITLES: Record<StepId, string> = {
  drain: 'Drain it in Slurm',
  record: 'Repair it, then write down what was done',
  probe: 'Probe now: every probe passes',
  ack: 'Acknowledge the error',
  endMaint: 'End maintenance',
  resume: 'Resume in Slurm',
};

/**
 * The title of a step on the way back to production, as the card and the next-step line say it. The
 * probe step can be done with a probe that was not checked: it does not say that every one passes.
 */
export const stepTitle = ({
  id,
  state,
  notChecked,
}: Pick<ProductionStep, 'id' | 'state' | 'notChecked'>): string =>
  id === 'probe' && state === 'done' && notChecked !== undefined
    ? 'Probe now: no probe fails'
    : STEP_TITLES[id];
