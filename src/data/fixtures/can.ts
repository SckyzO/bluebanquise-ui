// What a source can do, for the tests: everything, as the demo's, or nothing but reading, as a live
// site's.
import type { Can } from '../source';

export const CAN_ALL: Can = { actions: true, silences: true, store: true, routing: true };
export const CAN_NOTHING: Can = {
  actions: false,
  silences: false,
  store: false,
  routing: false,
};
