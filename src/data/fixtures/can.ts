// What a source can do, for the tests: everything, as the demo's; or nothing but reading and
// writing in BBUI's store, with no action on the packs and no plan, as a live site's.
import type { Can } from '../source';

export const CAN_ALL: Can = {
  actions: true,
  silences: true,
  plans: true,
  routing: true,
};
export const CAN_NOTHING: Can = {
  actions: false,
  silences: false,
  plans: false,
  routing: false,
};
