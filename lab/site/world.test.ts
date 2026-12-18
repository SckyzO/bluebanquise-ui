import { describe, expect, it } from 'vitest';
import { createWorld } from '../../src/sim/world';
import { createWorldRef } from './world';

const NOW = Date.UTC(2026, 11, 11, 9, 0, 0);

describe('the world reference', () => {
  it('gives the first world until it is renewed', () => {
    const first = createWorld(NOW);
    expect(createWorldRef(first).get()).toBe(first);
  });

  it('renews to a world at the given time, which get then gives', () => {
    const first = createWorld(NOW);
    const ref = createWorldRef(first);
    const renewed = ref.renew(NOW + 5000);
    expect(renewed.now).toBe(NOW + 5000);
    expect(ref.get()).toBe(renewed);
    expect(renewed).not.toBe(first);
  });
});
