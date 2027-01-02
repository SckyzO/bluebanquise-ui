// The Director's Previous step: the world rebuilt, and the scenario replayed up to the step before.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { wholeDetail } from '../data/fixtures/hosts';
import type { Snapshot } from '../data/model';
import { AUTOPLAY_MS, createDirector, MAX_WAIT_MS, type DirectorEnv } from './director';
import { createSimulatorSource } from './index';
import { SCENARIOS } from './scenarios';
import { advance, createWorld } from './world';

const NOW = Date.UTC(2026, 11, 11, 9, 0, 0);
const MINUTE = 60_000;

// The whole cluster runs for minutes of simulated time, once live and once more for each replay: a
// few seconds here, over twice that on a GitHub runner.
const REPLAY_TIMEOUT = 60_000;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

/** When the events and the notifications came, in ms before the snapshot. */
const ages = (s: Snapshot) => [...s.events, ...s.notifications].map((e) => s.now - e.ts);

/**
 * What the screens show, every time counted from the snapshot's own clock, the nanoseconds in the
 * id of an AUDIT line included. The plans made before the run follow the calendar: left out. So are
 * the times of the events and the notifications, which `ages` gives.
 */
function shown(s: Snapshot, runStart: number): unknown {
  const relative = (value: unknown): unknown => {
    if (typeof value === 'number') return value > 1e12 ? value - s.now : value;
    if (typeof value === 'string') {
      // A minute in the text of a plan's entry follows the step, which is played again later.
      return value
        .replace(/\b1\d{18}\b/g, (ns) => `${Number(ns.slice(0, 13)) - s.now}`)
        .replace(/\b\d{4}-\d\d-\d\d \d\d:\d\d\b/g, 'a minute');
    }
    if (value instanceof Map) return relative([...value]);
    if (Array.isArray(value)) return value.map(relative);
    if (value !== null && typeof value === 'object') {
      return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, relative(v)]));
    }
    return value;
  };
  const { hosts, alerts, silences, jobs, actions, sources, board } = s;
  const undated = <T extends { ts: number }>(list: T[]) => list.map((item) => ({ ...item, ts: 0 }));
  const events = undated(s.events);
  const notifications = undated(s.notifications);
  const { claims, lastUpdates } = board;
  const plans = board.plans.filter((p) => p.at >= runStart);
  return relative({
    hosts,
    alerts,
    silences,
    jobs,
    events,
    actions,
    notifications,
    sources,
    board: { claims, plans, lastUpdates },
  });
}

function demo() {
  const source = createSimulatorSource();
  const listener = vi.fn();
  const unsubscribe = source.subscribe(listener);
  const { director } = source;
  const state = () => shown(source.getSnapshot(), director.runStart());
  return { source, director, listener, unsubscribe, state };
}

describe("the Director's previous step", () => {
  // Uneven waits, off the ticks: a step that lets time pass must reach the same state again. The
  // packs give whole seconds, so each way back is on one: a run that starts between two seconds
  // would show its times rounded the other way.
  const WAITS = [21_300, 47_700, 8_150, 35_000, 12_400, 64_900, 18_000, 26_250];

  // Goes back from the last step to before the first: `states` holds each one, as it was live.
  type Seen = { is: unknown; ages: number[] };
  function goBack({ source, director, state }: ReturnType<typeof demo>, states: Seen[]) {
    for (let step = states.length - 3; step >= -1; step--) {
      director.previous();
      expect(director.getState()).toMatchObject({ step, auto: false, error: null });
      expect(source.getSnapshot().now).toBe(Date.now());
      const was = states[step + 1]!;
      expect(state(), `step ${step}`).toEqual(was.is);
      // The feed dates what it makes by the read that saw it: live, a read may come between two
      // ticks.
      ages(source.getSnapshot()).forEach((age, i) => {
        expect(Math.abs(age - was.ages[i]!)).toBeLessThanOrEqual(1000);
      });
    }
  }

  // The first step of an autoplay runs at the click, the others in a timer of the world, before the
  // rest of their tick: the order is part of the seed.
  it.each(SCENARIOS.map((s) => s.id))(
    'brings the cluster of %s back to each step of an autoplay',
    (id) => {
      const run = demo();
      const { source, director, unsubscribe, state } = run;
      const see = () => ({ is: state(), ages: ages(source.getSnapshot()) });
      vi.advanceTimersByTime(33_000);
      director.select(id);
      const states = [see()];
      director.autoplay(true);
      states.push(see());
      const { steps } = director.getState().scenario!;
      for (let i = 1; i < steps.length; i++) {
        vi.advanceTimersByTime(AUTOPLAY_MS);
        expect(director.getState().step).toBe(i);
        states.push(see());
      }
      vi.advanceTimersByTime(20_000);
      goBack(run, states);
      unsubscribe();
    },
    REPLAY_TIMEOUT
  );

  it.each(SCENARIOS.map((s) => s.id))(
    'brings the cluster of %s back to each step as it was when it ran',
    (id) => {
      const run = demo();
      const { source, director, unsubscribe, state } = run;
      vi.advanceTimersByTime(33_400);
      director.select(id);
      const states = [{ is: state(), ages: ages(source.getSnapshot()) }];
      const { steps } = director.getState().scenario!;
      steps.forEach((_, i) => {
        vi.advanceTimersByTime(WAITS[i]!);
        director.next();
        states.push({ is: state(), ages: ages(source.getSnapshot()) });
      });
      vi.advanceTimersByTime(21_000 - (Date.now() % 1000));
      goBack(run, states);
      unsubscribe();
    },
    REPLAY_TIMEOUT
  );

  it(
    'plays on from the step it went back to, as the first time',
    () => {
      const { director, unsubscribe, state } = demo();
      director.select('gpu');
      const play = () => {
        director.next();
        vi.advanceTimersByTime(20_000);
      };
      for (let i = 0; i < 4; i++) play();
      const before = state();
      director.previous();
      vi.advanceTimersByTime(20_000);
      play();
      expect(state()).toEqual(before);
      unsubscribe();
    },
    REPLAY_TIMEOUT
  );

  it(
    'loses what was done by hand',
    () => {
      const { source, director, unsubscribe } = demo();
      director.select('gpu');
      director.next();
      void source.store.addNote(['c017'], 'Swapped the DIMM', 'jdoe');
      source.act.ack(['c017'], 'seen', 'jdoe');
      vi.advanceTimersByTime(5000);
      director.next();
      director.previous();
      expect(wholeDetail(source.hostDetail('c017')).store.notes).toEqual([]);
      expect(source.getSnapshot().actions.some((a) => a.hosts.includes('c017'))).toBe(false);
      unsubscribe();
    },
    REPLAY_TIMEOUT
  );

  it(
    'keeps a scenario played before the one chosen',
    () => {
      const { source, director, unsubscribe } = demo();
      director.select('gpu');
      for (let i = 0; i < 4; i++) director.next();
      vi.advanceTimersByTime(10_000);
      const g042 = () => source.getSnapshot().hosts.find((h) => h.name === 'g042')!;
      expect(g042().packs.supervision).toBe('error');
      director.select('plan');
      director.next();
      director.previous();
      expect(director.getState()).toMatchObject({ scenario: { id: 'plan' }, step: -1 });
      expect(g042().packs.supervision).toBe('error');
      expect(source.getSnapshot().board.plans.some((p) => p.reason === 'BIOS 2.19 update')).toBe(
        false
      );
      unsubscribe();
    },
    REPLAY_TIMEOUT
  );

  it('does nothing before the first step', () => {
    const { source, director, listener, unsubscribe } = demo();
    director.previous();
    director.select('gpu');
    const start = director.runStart();
    vi.advanceTimersByTime(500);
    listener.mockClear();
    director.previous();
    expect(director.runStart()).toBe(start);
    expect(listener).not.toHaveBeenCalled();
    expect(source.director.getState().step).toBe(-1);
    unsubscribe();
  });

  it(
    'stops autoplay',
    () => {
      const { director, unsubscribe } = demo();
      director.select('rack');
      director.autoplay(true);
      vi.advanceTimersByTime(7000);
      expect(director.getState()).toMatchObject({ step: 1, auto: true });
      director.previous();
      expect(director.getState()).toMatchObject({ step: 0, auto: false });
      vi.advanceTimersByTime(30_000);
      expect(director.getState().step).toBe(0);
      unsubscribe();
    },
    REPLAY_TIMEOUT
  );

  it(
    'keeps Follow, and the Operation data frozen as they were at that step',
    () => {
      const { source, director, unsubscribe } = demo();
      const operation = () => {
        const { now, sources } = source.getSnapshot();
        return { age: now - sources.operation.asOf, frozen: director.getState().frozen };
      };
      director.select('rack');
      director.next();
      const before = operation();
      director.setFollow(false);
      director.freezeOperation(true);
      vi.advanceTimersByTime(10 * MINUTE);
      director.next();
      const stale = operation();
      expect(stale).toMatchObject({ frozen: true });
      expect(stale.age).toBeGreaterThan(10 * MINUTE);
      vi.advanceTimersByTime(5000);
      director.freezeOperation(false);
      director.next();
      director.previous();
      expect(operation()).toEqual(stale);
      // The freeze came after the first step: it is undone with what followed.
      director.previous();
      expect(operation()).toEqual(before);
      expect(director.getState().follow).toBe(false);
      unsubscribe();
    },
    REPLAY_TIMEOUT
  );

  it(
    'stops Prometheus again where it was, and starts it again',
    () => {
      const { source, director, unsubscribe } = demo();
      const prometheus = () => {
        const { now, sources } = source.getSnapshot();
        const { asOf, failure } = sources.prometheus;
        return {
          down: director.getState().prometheusDown,
          age: now - asOf,
          failure: failure?.message ?? null,
        };
      };
      const up = { down: false, age: 0, failure: null };
      director.stopPrometheus(true);
      vi.advanceTimersByTime(5000);
      director.stopPrometheus(false);
      director.select('rack');
      director.next();
      expect(prometheus()).toEqual(up);
      vi.advanceTimersByTime(20_000);
      director.stopPrometheus(true);
      vi.advanceTimersByTime(10_000);
      director.next();
      const silent = { down: true, age: 10_000, failure: 'Prometheus does not answer' };
      expect(prometheus()).toEqual(silent);
      vi.advanceTimersByTime(5000);
      director.stopPrometheus(false);
      director.freezeOperation(true);
      director.next();
      director.stopPrometheus(true);
      director.previous();
      expect(director.getState()).toMatchObject({ step: 1, frozen: false });
      expect(prometheus()).toEqual(silent);
      director.previous();
      expect(director.getState().step).toBe(0);
      expect(prometheus()).toEqual(up);
      unsubscribe();
    },
    REPLAY_TIMEOUT
  );

  // An alert ends while Prometheus is stopped: its Resolved event, and the alerts that it held back,
  // come at the same time in the run and in its replay.
  it.each([
    ['gpu', 4],
    ['rack', 2],
  ] as const)(
    'tells the same of an alert that ends while Prometheus is stopped: %s',
    (id, before) => {
      const { source, director, unsubscribe, state } = demo();
      const resolved = () => source.getSnapshot().events.filter((e) => e.kind === 'Resolved');
      director.select(id);
      for (let i = 0; i < before; i++) {
        director.next();
        vi.advanceTimersByTime(20_000);
      }
      director.stopPrometheus(true);
      vi.advanceTimersByTime(5000);
      const known = resolved().length;
      director.next();
      vi.advanceTimersByTime(20_000);
      expect(resolved().length).toBeGreaterThan(known);
      director.next();
      const [was, at] = [state(), ages(source.getSnapshot())];
      vi.advanceTimersByTime(5000);
      director.next();
      director.previous();
      expect(state()).toEqual(was);
      ages(source.getSnapshot()).forEach((age, i) => {
        expect(Math.abs(age - at[i]!)).toBeLessThanOrEqual(1000);
      });
      unsubscribe();
    },
    REPLAY_TIMEOUT
  );

  it(
    'finds the next step of an autoplay past a stop of Prometheus',
    () => {
      const { director, unsubscribe, state } = demo();
      director.select('gpu');
      director.autoplay(true);
      vi.advanceTimersByTime(AUTOPLAY_MS);
      vi.advanceTimersByTime(3000);
      director.stopPrometheus(true);
      vi.advanceTimersByTime(AUTOPLAY_MS - 3000);
      expect(director.getState().step).toBe(2);
      const before = state();
      vi.advanceTimersByTime(AUTOPLAY_MS);
      expect(director.getState().step).toBe(3);
      director.previous();
      expect(director.getState()).toMatchObject({ step: 2, prometheusDown: true, error: null });
      expect(state()).toEqual(before);
      unsubscribe();
    },
    REPLAY_TIMEOUT
  );

  it(
    'skips a step of an older scenario that a pack now refuses, and stays in the current one',
    () => {
      const { source, director, unsubscribe } = demo();
      const planOf = () =>
        source.getSnapshot().board.plans.find((p) => p.reason === 'BIOS 2.19 update')!;
      director.select('plan');
      director.next();
      // Cancelled by hand, so the scenario can plan it again. The replay has no such cancel.
      void source.store.cancelPlan(planOf().id, 'again', 'jdoe');
      director.select('plan');
      director.next();
      expect(director.getState()).toMatchObject({ step: 0, error: null });
      director.select('rack');
      for (let i = 0; i < 3; i++) director.next();
      director.previous();
      expect(director.getState()).toMatchObject({
        scenario: { id: 'rack' },
        step: 1,
        error: null,
      });
      unsubscribe();
    },
    REPLAY_TIMEOUT
  );

  it(
    'publishes once, the replay over, and sends no old line to a log tail',
    () => {
      const { source, director, listener, unsubscribe } = demo();
      const lines = vi.fn();
      const query = {
        host: '',
        group: '',
        rack: '',
        unit: '',
        levels: [],
        contains: '',
        windowMs: 15 * MINUTE,
        limit: 1000,
      };
      const stop = source.tailLogs(query, { onLines: lines, onError: () => {} });
      director.select('gpu');
      for (let i = 0; i < 5; i++) {
        director.next();
        vi.advanceTimersByTime(20_000);
      }
      listener.mockClear();
      lines.mockClear();
      director.previous();
      expect(listener).toHaveBeenCalledTimes(1);
      expect(lines).not.toHaveBeenCalled();
      stop();
      unsubscribe();
    },
    REPLAY_TIMEOUT
  );
});

describe('previous on a bare environment', () => {
  function bare(over: Partial<DirectorEnv> = {}) {
    let world = createWorld(NOW);
    const run = vi.fn(() => 'job-1');
    const renew = (at: number) => (world = createWorld(at));
    const lengths: number[] = [];
    const director = createDirector({
      scenarios: SCENARIOS,
      world: () => world,
      run,
      store: {
        claim: vi.fn(),
        addLogbookEntry: vi.fn(),
        plan: vi.fn(),
        planStarts: vi.fn(),
        planEnds: vi.fn(),
      },
      publish: () => {},
      rebuild: () => renew(NOW),
      replay: (ms, play) => {
        lengths.push(ms);
        renew(NOW - ms);
        play((at) => advance(world, NOW - ms + at));
        advance(world, NOW);
      },
      identify: () => {},
      ...over,
    });
    return { director, run, lengths, wait: (ms: number) => advance(world, world.now + ms) };
  }

  it('stops at the last step that ran when a pack refuses one on the way', () => {
    const { director, run } = bare();
    director.select('rack');
    for (let i = 0; i < 5; i++) director.next();
    expect(director.getState().step).toBe(4);
    run.mockImplementation(() => {
      throw new Error('c129 is held by a job');
    });
    // Step 4 of 5, the probe, is the first the packs hear of.
    director.previous();
    expect(director.getState()).toMatchObject({
      step: 2,
      error: 'c129 is held by a job',
      refusals: 1,
    });
    run.mockImplementation(() => 'job-1');
    director.next();
    expect(director.getState()).toMatchObject({ step: 3, error: null });
  });

  it('replays the waits between the steps, a very long one cut to the longest', () => {
    const { director, lengths, wait } = bare();
    wait(5000);
    director.select('rack');
    wait(MAX_WAIT_MS + 10 * MINUTE);
    director.next();
    wait(MINUTE);
    director.next();
    wait(MINUTE);
    director.next();
    director.previous();
    director.previous();
    director.previous();
    expect(lengths).toEqual([5000 + MAX_WAIT_MS + MINUTE, 5000 + MAX_WAIT_MS, 5000]);
  });

  it('refuses where the world only goes forward, as in the lab', () => {
    const { director } = bare({ replay: undefined });
    director.select('rack');
    director.next();
    expect(() => director.previous()).toThrow('only goes forward');
    expect(director.getState().step).toBe(0);
  });
});
