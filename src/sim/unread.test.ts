// The source builds a snapshot when somebody reads it: the ticks nobody reads only tell the feed.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AUTOPLAY_MS } from './director';
import { createSimulatorSource } from './index';
import { SCENARIOS } from './scenarios';
import { serialize } from './serialize';
import { createWorld } from './world';

// Every snapshot starts with it.
vi.mock('./serialize', { spy: true });
const builds = vi.mocked(serialize);

const NOW = Date.UTC(2026, 11, 11, 9, 0, 0);
// A scenario played twice, once with every snapshot built: a few seconds here, over twice that on a
// GitHub runner.
const PLAY_TIMEOUT = 60_000;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
});

describe('a snapshot nobody reads', () => {
  it('is not built, and the next read gives the world as it is by then, once', () => {
    const source = createSimulatorSource();
    const leave = source.subscribe(() => {});
    builds.mockClear();
    vi.advanceTimersByTime(30_000);
    source.act.ack(['c017'], 'seen', 'jdoe');
    expect(builds).not.toHaveBeenCalled();
    const read = source.getSnapshot();
    expect(read.now).toBe(NOW + 30_000);
    expect(read.actions[0]).toMatchObject({ action: 'acknowledge', hosts: ['c017'] });
    expect(source.getSnapshot()).toBe(read);
    expect(builds).toHaveBeenCalledTimes(1);
    leave();
  });

  it('is built once for a listener that reads it, however many read', () => {
    const source = createSimulatorSource();
    const leaves = [1, 2].map(() => source.subscribe(() => void source.getSnapshot()));
    builds.mockClear();
    vi.advanceTimersByTime(1000);
    expect(builds).toHaveBeenCalledTimes(1);
    leaves.forEach((leave) => leave());
  });

  it('that could not be built is not replaced by the one before', () => {
    const source = createSimulatorSource();
    const leave = source.subscribe(() => {});
    vi.advanceTimersByTime(5000);
    builds.mockImplementationOnce(() => {
      throw new Error('no answer');
    });
    expect(() => source.getSnapshot()).toThrow('no answer');
    expect(source.getSnapshot().now).toBe(NOW + 5000);
    leave();
  });
});

// Reading must change nothing. With a reader, this also builds the snapshot of every tick of each
// scenario: one that cannot be built fails here, where a test that reads only the end would not see it.
describe('a scenario played to its end', () => {
  function play(id: (typeof SCENARIOS)[number]['id'], isRead: boolean) {
    vi.setSystemTime(NOW);
    const world = createWorld(NOW);
    const source = createSimulatorSource(world);
    builds.mockClear();
    let told = 0;
    const leave = source.subscribe(() => {
      told++;
      if (isRead) source.getSnapshot();
    });
    source.director.select(id);
    source.director.autoplay(true);
    vi.advanceTimersByTime(SCENARIOS.find((s) => s.id === id)!.steps.length * AUTOPLAY_MS + 60_000);
    const built = builds.mock.calls.length;
    const end = {
      director: source.director.getState(),
      snapshot: source.getSnapshot(),
      journal: world.bbui.entries,
      logs: world.logs,
    };
    leave();
    return { end, told, built };
  }

  it.each(SCENARIOS.map((s) => [s.id, s.steps.length] as const))(
    'ends the same whether every snapshot of %s is read or none',
    (id, steps) => {
      const read = play(id, true);
      const unread = play(id, false);
      expect(read.end.director).toMatchObject({ step: steps - 1, error: null });
      expect(read.end.snapshot.notifications.length).toBeGreaterThan(0);
      expect(read.built).toBeGreaterThanOrEqual(read.told);
      expect(unread.built).toBeLessThan(read.built / 10);
      expect(unread.end).toEqual(read.end);
    },
    PLAY_TIMEOUT
  );
});
