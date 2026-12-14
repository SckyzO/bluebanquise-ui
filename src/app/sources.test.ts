import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SOURCES, loadSources, saveSources } from './sources';

const KEY = 'bbui.sources';

describe('sources', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  it('defaults when nothing is stored', () => {
    const defaults = Object.fromEntries(SOURCES.map((s) => [s.key, s.defaultUrl]));
    expect(loadSources()).toEqual(defaults);
    expect(SOURCES.map((s) => s.key)).toEqual([
      'prometheus',
      'alertmanager',
      'loki',
      'supervision',
      'operation',
      'slurm',
    ]);
  });

  it('keeps a stored valid URL and drops an invalid one', () => {
    localStorage.setItem(
      KEY,
      JSON.stringify({ prometheus: 'https://prom.example:9090', loki: 'ftp://x', slurm: 3 })
    );
    const loaded = loadSources();
    expect(loaded.prometheus).toBe('https://prom.example:9090');
    expect(loaded.loki).toBe('http://mg1:3100');
    expect(loaded.slurm).toBe('http://mg1:6820');
  });

  it('round-trips and never throws on blocked storage', () => {
    saveSources({ ...loadSources(), loki: 'http://loki:3100' });
    expect(loadSources().loki).toBe('http://loki:3100');
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });
    expect(() => saveSources(loadSources())).not.toThrow();
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(loadSources().loki).toBe('http://mg1:3100');
  });
});
