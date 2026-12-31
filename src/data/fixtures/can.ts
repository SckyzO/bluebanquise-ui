// What a source can do, for the tests: everything, as the demo's; or nothing but reading and
// writing in BBUI's store, as a live site whose server runs no plan.
import type { Can } from '../source';

export const CAN_ALL: Can = {
  actions: true,
  silences: true,
  plans: true,
  routing: true,
  silenceLinks: true,
  testProbe: true,
};
export const CAN_NOTHING: Can = {
  actions: false,
  silences: false,
  plans: false,
  routing: false,
  silenceLinks: false,
  testProbe: false,
};
