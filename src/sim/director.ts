// The Director: the demo's script. It runs a scenario step by step, or on autoplay, against the
// world of the simulator. It is not part of the DataSource: phase 2 has no Director.
import type { Actions } from '../data/source';
import { SCENARIOS, type Scenario } from './scenarios';
import { after, freezeOperation, type World } from './world';

/** The time between two steps on autoplay, on the world clock. */
const AUTOPLAY_MS = 7000;

export interface DirectorState {
  scenario: Scenario | null;
  /** Index of the step last run, -1 before the first. */
  step: number;
  auto: boolean;
  /** Navigate to the view of each step as it runs. */
  follow: boolean;
  /** The Operation worker reads nothing: its data ages. */
  frozen: boolean;
  /** Why the last step did not run (a pack refused it); null otherwise. */
  error: string | null;
}

export interface Director {
  scenarios: readonly Scenario[];
  subscribe(listener: () => void): () => void;
  getState(): DirectorState;
  /** Chooses a scenario, back at its first step. */
  select(id: Scenario['id']): void;
  /** Runs the next step; the end of the scenario stops autoplay. A refused step sets `error`. */
  next(): void;
  autoplay(on: boolean): void;
  setFollow(on: boolean): void;
  freezeOperation(on: boolean): void;
  /** The cluster back to its baseline: a new world from the same seed. */
  reset(): void;
}

/** What the Director needs of the simulator. */
interface DirectorEnv {
  world(): World;
  act: Actions;
  /** The world changed: read it again. */
  publish(): void;
  /** Replace the world by a new one from the same seed. */
  rebuild(): void;
}

const INITIAL: DirectorState = {
  scenario: null,
  step: -1,
  auto: false,
  follow: true,
  frozen: false,
  error: null,
};

export function createDirector(env: DirectorEnv): Director {
  let state = INITIAL;
  const listeners = new Set<() => void>();
  // Bumped by everything that ends what was scheduled: the next step (its timed effects and the
  // autoplay chain belong to the step), a scenario switch, a pause and a reset.
  let generation = 0;

  function set(next: Partial<DirectorState>) {
    state = { ...state, ...next };
    for (const listener of listeners) listener();
  }

  function schedule() {
    const mine = generation;
    after(env.world(), AUTOPLAY_MS, () => {
      if (mine === generation && state.auto) next();
    });
  }

  // Never throws: a step a pack refuses stops the script where it is and is told in `error`. It
  // also runs in a world timer, where an exception would break the tick.
  function next() {
    const { scenario, step } = state;
    generation++;
    if (scenario === null || step >= scenario.steps.length - 1) {
      set({ auto: false });
      return;
    }
    const mine = generation;
    const later = (ms: number, run: (w: World) => void) =>
      after(env.world(), ms, (w) => {
        if (mine === generation) run(w);
      });
    try {
      scenario.steps[step + 1].run?.({ w: env.world(), act: env.act, later });
    } catch (e) {
      if (!(e instanceof Error)) throw e;
      set({ auto: false, error: e.message });
      env.publish();
      return;
    }
    set({ step: step + 1, error: null });
    env.publish();
    if (state.auto) schedule();
  }

  return {
    scenarios: SCENARIOS,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getState: () => state,
    select(id) {
      generation++;
      set({
        scenario: SCENARIOS.find((s) => s.id === id) ?? null,
        step: -1,
        auto: false,
        error: null,
      });
    },
    next,
    autoplay(on) {
      generation++;
      set({ auto: on });
      if (on) next();
    },
    setFollow: (follow) => set({ follow }),
    freezeOperation(on) {
      freezeOperation(env.world(), on);
      set({ frozen: on });
      env.publish();
    },
    reset() {
      generation++;
      env.rebuild();
      state = { ...INITIAL, follow: state.follow };
      for (const listener of listeners) listener();
      env.publish();
    },
  };
}
