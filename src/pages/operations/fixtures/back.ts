// Test helper of Back today and the handover band: a return to production as the board lists it, by hand.
import type { Board } from '../../../data/model';
import { HOUR, NOW } from './ops';

export type BoardReturn = Board['back'][number];

/** A Resume of c001 by alice an hour before NOW, after 3 hours out, titled "Fan replaced". */
export function makeReturn(over: Partial<BoardReturn> = {}): BoardReturn {
  return {
    id: 'j-1',
    kind: 'action',
    hosts: ['c001'],
    action: 'Resume',
    by: 'alice',
    at: NOW - HOUR,
    outSince: NOW - 4 * HOUR,
    text: '',
    title: 'Fan replaced',
    ...over,
  };
}
