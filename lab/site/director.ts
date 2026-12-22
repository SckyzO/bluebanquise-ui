import type { Actions } from '../../src/data/source';
import { claimHosts, addLogbookEntry } from '../../src/sim/bbui';
import { createDirector, type Director } from '../../src/sim/director';
import { power } from '../../src/sim/operation';
import { createPlan } from '../../src/sim/planner';
import type { ScenarioStore } from '../../src/sim/scenarios';
import { drain, resume } from '../../src/sim/slurm-actions';
import { ack, maintStart, maintStop, probe } from '../../src/sim/supervision';
import type { World } from '../../src/sim/world';
import type { WorldRef } from './world';

// The lab's Director: the simulator's, with the lab's environment. A step is applied to the world as
// the packs' API applies a request, and each action leaves its AUDIT line.

/** The time between two steps on autoplay: long enough for real rules to fire. */
export const LAB_AUTOPLAY_MS = 45_000;

const SILENCES = 'In the lab, silences go to Alertmanager';

/** The packs' actions on the world `world` gives at each call, so a reset is followed. */
export function labActions(world: () => World): Actions {
  return {
    ack: (hosts, reason, user) => ack(world(), hosts, reason, user).id,
    maintStart: (hosts, reason, user) => maintStart(world(), hosts, reason, user).id,
    maintStop: (hosts, reason, user) => maintStop(world(), hosts, reason, user).id,
    probe: (hosts, user) => probe(world(), hosts, user).id,
    drain: (hosts, reason, user) => drain(world(), hosts, reason, user).id,
    resume: (hosts, user) => resume(world(), hosts, user).id,
    power: (hosts, action, user) => power(world(), hosts, action, user).id,
    silence() {
      throw new Error(SILENCES);
    },
    expireSilence() {
      throw new Error(SILENCES);
    },
  };
}

/** The scenarios' store writes, to the world's simulated store, which nobody reads in the lab. */
export function labStore(world: () => World): ScenarioStore {
  return {
    claim: (hosts, user, takeOver) => claimHosts(world(), hosts, user, takeOver),
    addLogbookEntry: (host, entry, user) => addLogbookEntry(world(), host, entry, user).id,
    plan: (input, user) => createPlan(world(), input, user).id,
  };
}

type Deps = {
  ref: WorldRef;
  now(): number;
  /** The world changed: arm the clock, print the new lines. */
  afterWrite(): void;
};

export function createLabDirector({ ref, now, afterWrite }: Deps): Director {
  return createDirector(
    {
      world: ref.get,
      run: (request) => request.send(labActions(ref.get)),
      store: labStore(ref.get),
      publish: afterWrite,
      rebuild() {
        ref.renew(now());
      },
      // BBUI has its own login in the lab: the Director has nobody to identify.
      identify() {},
    },
    LAB_AUTOPLAY_MS
  );
}
