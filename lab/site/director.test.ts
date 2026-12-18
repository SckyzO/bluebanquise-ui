import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createWorld } from '../../src/sim/world';
import { startClock } from './clock';
import { createLabDirector, LAB_AUTOPLAY_MS, labActions, labStore } from './director';
import { createWorldRef, type WorldRef } from './world';

const NOW = Date.UTC(2026, 11, 11, 9, 0, 0);

let ref: WorldRef;

beforeEach(() => {
  ref = createWorldRef(createWorld(NOW));
});

describe('the lab actions', () => {
  it('start a pack job and write its AUDIT line, as the pack does', () => {
    const id = labActions(ref.get).probe(['c001'], 'jdoe');
    const w = ref.get();
    expect(w.actions.some((j) => j.id === id && j.pack === 'supervision')).toBe(true);
    expect(w.journal[0].line).toContain('user="jdoe"');
    expect(w.journal[0].line).toContain('AUDIT');
  });

  it('read the world at each call, so a reset is followed', () => {
    const actions = labActions(ref.get);
    ref.renew(NOW + 1000);
    const id = actions.probe(['c001'], 'jdoe');
    expect(ref.get().actions.some((j) => j.id === id)).toBe(true);
  });

  it('refuse a silence: silences go to Alertmanager', () => {
    const actions = labActions(ref.get);
    const message = 'In the lab, silences go to Alertmanager';
    expect(() => actions.silence({ endsAt: NOW, comment: 'x' }, 'jdoe')).toThrow(message);
    expect(() => actions.expireSilence('s-1')).toThrow(message);
  });
});

describe('the lab store', () => {
  it('claims hosts in the simulated store', () => {
    expect(labStore(ref.get).claim(['c001'], 'jdoe', false)).toEqual(['c001']);
  });
});

describe('the lab Director', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });
  afterEach(() => vi.useRealTimers());

  it('plays one step every 45 s on the site clock', () => {
    expect(LAB_AUTOPLAY_MS).toBe(45_000);
    const clock = startClock(
      ref.get,
      () => {},
      () => {}
    );
    try {
      const director = createLabDirector({ ref, now: Date.now, afterWrite: clock.rearm });
      director.select('rack');
      director.autoplay(true);
      expect(director.getState().step).toBe(0);
      vi.advanceTimersByTime(44_999);
      expect(director.getState().step).toBe(0);
      vi.advanceTimersByTime(1);
      expect(director.getState().step).toBe(1);
    } finally {
      clock.stop();
    }
  });

  it('rebuilds the world through the reference, at now', () => {
    const director = createLabDirector({ ref, now: Date.now, afterWrite: () => {} });
    const before = ref.get();
    vi.setSystemTime(NOW + 5000);
    director.reset();
    expect(ref.get()).not.toBe(before);
    expect(ref.get().runStart).toBe(NOW + 5000);
  });
});
