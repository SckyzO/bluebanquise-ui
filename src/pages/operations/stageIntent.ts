import type { Stage } from './types';

/** Each stage's color (spec §5): the dot of its counter and its badge in the table. */
export const STAGE_INTENT: Record<Stage, 'danger' | 'warning' | 'info' | 'success'> = {
  detected: 'danger',
  taken: 'warning',
  maintenance: 'info',
  back: 'success',
};
