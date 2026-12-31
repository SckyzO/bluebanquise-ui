// The Director: the demo's script. It runs a scenario step by step, or on autoplay, against the
// world of the simulator. It is not part of the DataSource: phase 2 has no Director.
import type { GpuMetric, RangeMetric } from '../data/range';
import type { ActionRequest } from '../data/runAction';
import type { Identity } from '../data/source';
import { measuredSince } from './history';
import type { Scenario, ScenarioStore } from './scenarios';
import { int, mulberry32 } from './rng';
import type { ClusterSize } from './site';
import { DEFAULT_SEED, after, freezeOperation, stopPrometheus, type World } from './world';

/** The time between two steps on autoplay, on the world clock. */
export const AUTOPLAY_MS = 7000;

/**
 * The longest wait between two steps that `previous` replays, so a demo left on a step for hours
 * does not replay them all. All a step starts is over well before (the longest is the plan's 10
 * minutes ahead and 10 minutes long): the hosts of the scenario come back to the same state. The
 * rest of the cluster (its jobs, its logs) had less time to move, so it differs.
 */
export const MAX_WAIT_MS = 30 * 60_000;

export interface DirectorState {
  /** The cluster that the demo runs on. The scenarios play on the medium one alone. */
  size: ClusterSize;
  scenario: Scenario | null;
  /** Index of the step last run, -1 before the first. */
  step: number;
  auto: boolean;
  /** Navigate to the view of each step as it runs. */
  follow: boolean;
  /** The Operation worker reads nothing: its data ages. */
  frozen: boolean;
  /** Prometheus answers nothing, neither the pages nor the probes. */
  prometheusDown: boolean;
  /** Why the last step did not run (a pack refused it); null otherwise. */
  error: string | null;
}

export interface Director {
  scenarios: readonly Scenario[];
  subscribe(listener: () => void): () => void;
  getState(): DirectorState;
  /** Chooses a scenario, back at its first step. Does nothing out of the medium cluster. */
  select(id: Scenario['id']): void;
  /** Runs the next step; the end of the scenario stops autoplay. A refused step sets `error`. */
  next(): void;
  /**
   * Back to the step before, as it was when it had just run: a new world, on which the run is
   * played again up to that step, waits, freezes of the Operation data and stops of Prometheus
   * included. What was done by hand since the start is lost, as with a reset. It stops autoplay, and
   * does nothing before the first step.
   */
  previous(): void;
  autoplay(on: boolean): void;
  setFollow(on: boolean): void;
  freezeOperation(on: boolean): void;
  stopPrometheus(on: boolean): void;
  /** The cluster back to its baseline: a new world from the same seed, of the same size. */
  reset(): void;
  /**
   * Another cluster, at its baseline, as after a reset: no step to go back to. Does nothing for the
   * size it has. The large one takes about 2 s to make.
   */
  setSize(size: ClusterSize): void;
  /** When the run started on the world clock, ms since 1970: before it, the history is generated. */
  runStart(): number;
  /**
   * Where the measured history of a series starts, ms since 1970: the run start, or the oldest
   * sample its ring still holds. Before it, the history of a range query is generated. A GPU
   * series reads the host's GPU 0, and throws for a host with no GPU.
   */
  measuredSince(metric: RangeMetric | GpuMetric, host?: string): number;
  /**
   * The demo's stand-in for the login: who the store answers to (a viewer reads no journal). It
   * publishes when the identity changes. The data source of phase 2 has no Director: the server
   * reads the session.
   */
  setIdentity(who: Identity): void;
  /** The simulated "Test connection": a latency, the same for the same URL every time. */
  testSource(url: string): { latencyMs: number };
}

/** What the Director needs of the simulator. */
export interface DirectorEnv {
  /** The ones it plays, in the order of the panel. */
  scenarios: readonly Scenario[];
  world(): World;
  /** Sends an action through `runAction`: the job id. */
  run(request: ActionRequest, user: string): string;
  /** The writes the scenarios make. They need not publish: the Director does, after each step. */
  store: ScenarioStore;
  /** The world changed: read it again. */
  publish(): void;
  /** Replaces the world by a new one from the same seed, of the same size. */
  rebuild(): void;
  /** Replaces the world by one of that size. Absent in the lab, whose site is the medium cluster. */
  resize?(size: ClusterSize): void;
  /**
   * Replaces the world by a new one from the same seed, `ms` into its run: `play` runs the steps,
   * and brings the clock to each with `runTo`, in ms since the run started. Nothing is published,
   * the writes of the steps included. Absent in the lab, which only goes forward: its Prometheus,
   * Alertmanager and Loki keep what they were sent.
   */
  replay?(ms: number, play: (runTo: (at: number) => void) => void): void;
  /** Sets who is logged in; publishes when it changed. */
  identify(who: Identity): void;
}

type Step = Scenario['steps'][number];

/** What the presenter did, for `previous` to play again. `at` is in ms since the run started. */
type Move = { at: number } & (
  | { kind: 'select' }
  /** `auto`: autoplay ran it, in a timer of the world. */
  | { kind: 'step'; step: Step; auto: boolean }
  | { kind: 'freeze'; on: boolean }
  | { kind: 'prometheus'; on: boolean }
);

// A switch of the panel, which is no step of the script.
const isSwitch = (move: Move | undefined) => move?.kind === 'freeze' || move?.kind === 'prometheus';

// The moves with no wait longer than MAX_WAIT_MS.
function shorten(moves: Move[]): Move[] {
  let last = 0;
  let at = 0;
  return moves.map((move) => {
    at += Math.min(move.at - last, MAX_WAIT_MS);
    last = move.at;
    return { ...move, at };
  });
}

const INITIAL: Omit<DirectorState, 'size'> = {
  scenario: null,
  step: -1,
  auto: false,
  follow: true,
  frozen: false,
  prometheusDown: false,
  error: null,
};

export function createDirector(env: DirectorEnv, autoplayMs = AUTOPLAY_MS): Director {
  let state: DirectorState = { ...INITIAL, size: env.world().site.size };
  const listeners = new Set<() => void>();
  // Bumped by everything that ends the autoplay chain: a manual step, a pause, a scenario switch
  // and a reset.
  let generation = 0;
  // Every move since the run started, the oldest first.
  let moves: Move[] = [];
  // The timed effects of the step last run (`later`): they run when due, or at once when the next
  // step comes, so a step always reaches its end state. A scenario switch or a reset drops them.
  let effects: { at: number; seq: number; done: boolean; run: (w: World) => void }[] = [];

  // An effect can start others (a probe starts its on_fail): they are the step's too, so they run
  // before the next step as well.
  function flush() {
    for (;;) {
      const pending = effects.filter((e) => !e.done).sort((a, b) => a.at - b.at || a.seq - b.seq);
      effects = [];
      if (pending.length === 0) return;
      for (const e of pending) {
        e.done = true;
        e.run(env.world());
      }
    }
  }

  function cancel() {
    for (const e of effects) e.done = true;
    effects = [];
  }

  function set(next: Partial<DirectorState>) {
    state = { ...state, ...next };
    for (const listener of listeners) listener();
  }

  function schedule() {
    const mine = generation;
    after(env.world(), autoplayMs, () => {
      if (mine === generation && state.auto) next(true);
    });
  }

  /** The time of a move made now. */
  function sinceStart(): number {
    const w = env.world();
    return w.now - w.runStart;
  }

  // Runs a step on the world. Gives why a pack refused it, or null.
  function play(step: Step): string | null {
    const later = (ms: number, run: (w: World) => void) => {
      const w = env.world();
      const effect = { at: w.now + ms, seq: effects.length, done: false, run };
      effects.push(effect);
      after(w, ms, (world) => {
        if (effect.done) return;
        effect.done = true;
        run(world);
      });
    };
    try {
      step.run?.({ w: env.world(), run: env.run, store: env.store, later });
      return null;
    } catch (e) {
      if (!(e instanceof Error)) throw e;
      return e.message;
    }
  }

  // Never throws: a step a pack refuses stops the script where it is and is told in `error`. It
  // also runs in a world timer, where an exception would break the tick.
  function next(auto = false) {
    const { scenario, step } = state;
    generation++;
    flush();
    if (scenario === null || step >= scenario.steps.length - 1) {
      set({ auto: false });
      return;
    }
    const following = scenario.steps[step + 1];
    const error = play(following);
    if (error !== null) {
      set({ auto: false, error });
      env.publish();
      return;
    }
    moves.push({ at: sinceStart(), kind: 'step', step: following, auto });
    set({ step: step + 1, error: null });
    env.publish();
    if (state.auto) schedule();
  }

  function previous() {
    if (state.step < 0) return;
    if (env.replay === undefined) throw new Error('This demo only goes forward.');
    generation++;
    cancel();
    // Without the last step, and what came after the move before it.
    const past = [...moves];
    while (isSwitch(past.at(-1))) past.pop();
    past.pop();
    while (isSwitch(past.at(-1))) past.pop();
    const kept = shorten(past);
    moves = [];
    let step = -1;
    let frozen = false;
    let prometheusDown = false;
    let error: string | null = null;
    const playMove = (i: number) => {
      const move = kept[i];
      if (move.kind === 'select') {
        cancel();
        step = -1;
        error = null;
      } else if (move.kind === 'freeze') {
        frozen = move.on;
        freezeOperation(env.world(), frozen);
      } else if (move.kind === 'prometheus') {
        prometheusDown = move.on;
        stopPrometheus(env.world(), prometheusDown);
      } else {
        // The rest of a scenario is skipped once a step is refused: it ran before, but maybe thanks
        // to something done by hand, which is lost.
        if (error !== null) return;
        flush();
        error = play(move.step);
        if (error !== null) return;
        step++;
        // Autoplay runs the next step in a timer set now, before the rest of the tick: the order is
        // part of the seed.
        const j = kept.findIndex((m, k) => k > i && !isSwitch(m));
        const then = kept[j];
        if (then?.kind === 'step' && then.auto) {
          after(env.world(), then.at - move.at, () => playMove(j));
        }
      }
      moves.push(move);
    };
    env.replay(kept.at(-1)?.at ?? 0, (runTo) => {
      kept.forEach((move, i) => {
        runTo(move.at);
        if (move.kind !== 'step' || !move.auto) playMove(i);
      });
    });
    set({ step, auto: false, frozen, prometheusDown, error });
    env.publish();
  }

  // The state goes back to the start with the world that `renew` makes; only Follow stays.
  function startAgain(renew: () => void) {
    generation++;
    cancel();
    moves = [];
    renew();
    set({ ...INITIAL, follow: state.follow, size: env.world().site.size });
    env.publish();
  }

  return {
    scenarios: env.scenarios,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getState: () => state,
    select(id) {
      if (state.size !== 'medium') return;
      generation++;
      cancel();
      moves.push({ at: sinceStart(), kind: 'select' });
      set({
        scenario: env.scenarios.find((s) => s.id === id) ?? null,
        step: -1,
        auto: false,
        error: null,
      });
    },
    next: () => next(),
    previous,
    autoplay(on) {
      generation++;
      set({ auto: on });
      if (on) next();
    },
    setFollow: (follow) => set({ follow }),
    freezeOperation(on) {
      freezeOperation(env.world(), on);
      moves.push({ at: sinceStart(), kind: 'freeze', on });
      set({ frozen: on });
      env.publish();
    },
    stopPrometheus(on) {
      stopPrometheus(env.world(), on);
      moves.push({ at: sinceStart(), kind: 'prometheus', on });
      set({ prometheusDown: on });
      env.publish();
    },
    testSource(url) {
      // A hash of the seed and the URL, not a draw from the world: testing a source must not
      // move the world's random sequence.
      let h = DEFAULT_SEED;
      for (const ch of url) h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193);
      return { latencyMs: int(mulberry32(h), 5, 40) };
    },
    setIdentity: (who) => env.identify(who),
    runStart: () => env.world().runStart,
    measuredSince: (metric, host) => measuredSince(env.world(), metric, host),
    reset: () => startAgain(env.rebuild),
    setSize(size) {
      const { resize } = env;
      if (resize === undefined) throw new Error('This demo keeps its size.');
      if (size !== state.size) startAgain(() => resize(size));
    },
  };
}
