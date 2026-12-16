// The steps of a tick, in the order they run after the scheduler. The order is part of the seed: a
// step draws its random numbers after the steps before it.
import { computeAlerts } from './alerts';
import { bbuiWorker } from './bbui';
import { genLogs } from './logs';
import { sampleMetrics } from './metrics';
import { planWorker } from './planner';
import { schedule } from './slurm';
import { probeLoop } from './supervision';
import type { Step } from './world';

export const STEPS: readonly Step[] = [
  probeLoop,
  schedule,
  computeAlerts,
  genLogs,
  sampleMetrics,
  planWorker,
  bbuiWorker,
];
