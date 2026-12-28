// What a source can do, for the tests: everything, as the demo's; nothing but reading; or BBUI's
// store alone, with no action on the packs and no plan, as a live site's.
import type { Can } from '../source';

export const CAN_ALL: Can = {
  actions: true,
  silences: true,
  store: true,
  plans: true,
  routing: true,
};
export const CAN_NOTHING: Can = {
  actions: false,
  silences: false,
  store: false,
  plans: false,
  routing: false,
};
export const CAN_STORE: Can = { ...CAN_NOTHING, store: true };
