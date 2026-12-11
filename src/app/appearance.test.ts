import { beforeEach, describe, expect, it } from 'vitest';
import { loadAppearance, saveAppearance } from './appearance';

describe('appearance', () => {
  beforeEach(() => localStorage.clear());

  it('defaults to deep-blue and blue', () => {
    const value = loadAppearance();
    expect(value.theme).toBe('deep-blue');
    expect(value.accent).toBe('blue');
  });

  it('round-trips a saved value', () => {
    const saved = {
      ...loadAppearance(),
      theme: 'sand',
      accent: 'teal',
      container: 'boxed',
    } as const;
    saveAppearance(saved);
    expect(loadAppearance()).toEqual(saved);
  });

  it('ignores a corrupt stored value', () => {
    localStorage.setItem('bbui.appearance', '{');
    expect(loadAppearance().theme).toBe('deep-blue');
  });
});
