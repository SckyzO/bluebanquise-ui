import { toast } from '@sckyzo/cosmos-react';
import type { Director } from '../sim/director';

/** Runs the next step of the Director; a step a pack refuses (a busy node…) says why in a toast. */
export function nextStep(director: Director): void {
  try {
    director.next();
  } catch (e) {
    if (!(e instanceof Error)) throw e;
    toast.error('Step refused', { description: e.message });
  }
}
