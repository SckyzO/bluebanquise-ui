import type { Layer, StateKey } from '../../../components/mapLayers';

/** What each state of each layer means (spec section 1), shown under its label in the editor. */
export const STATE_MEANINGS: Record<Layer, Partial<Record<StateKey, string>>> = {
  fed: {
    ok: 'Every pack says OK',
    error: 'A pack reports an error',
    maintenance: 'In maintenance in Supervision',
    unknown: 'No fresh data from a pack',
  },
  sup: {
    ok: 'The last probes passed',
    error: 'A probe failed',
    maintenance: 'Out of production for a while',
    unknown: 'No probe has run yet',
  },
  power: {
    ok: 'Powered on',
    off: 'Powered off',
    error: 'The BMC does not answer',
    unknown: 'No fresh data from Operation',
  },
  slurm: {
    idle: 'Ready, no job running',
    mix: 'Some CPUs run jobs',
    alloc: 'Every CPU runs jobs',
    resuming: 'Resumed, its slurmd has not answered yet',
    drain: 'No new job starts',
    down: 'Not responding to Slurm',
    unknown: 'No fresh data from Slurm',
    none: 'In no partition',
  },
  alerts: {
    error: 'A critical alert fires',
    warning: 'A warning fires',
    none: 'Nothing fires',
  },
};
