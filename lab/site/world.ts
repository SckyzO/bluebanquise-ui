import { createWorld, type World } from '../../src/sim/world';

// The site's world, behind one reference: a reset (the control API's) renews it, and every
// consumer reads it through `get` at each use, never keeps it.

export type WorldRef = {
  get(): World;
  /** Replaces the world by a new one at `now`, from the default seed, and gives it. */
  renew(now: number): World;
};

export function createWorldRef(first: World): WorldRef {
  let current = first;
  return {
    get: () => current,
    renew(now) {
      current = createWorld(now);
      return current;
    },
  };
}
