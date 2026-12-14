import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CONFIG, validateConfig } from '../config';
import {
  applyOverrides,
  clearOverrides,
  configFile,
  loadOverrides,
  saveOverrides,
} from './configOverrides';

describe('config overrides', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  it('an override replaces the deployed value', () => {
    const merged = applyOverrides(DEFAULT_CONFIG, {
      clusterName: 'orion',
      links: { grafana: 'https://g.example/d/x' },
      slurm: { partitionsCardsMax: 8 },
    });
    expect(merged.clusterName).toBe('orion');
    expect(merged.links.grafana).toBe('https://g.example/d/x');
    expect(merged.links.prometheus).toBe(DEFAULT_CONFIG.links.prometheus);
    expect(merged.slurm).toEqual({ partitionsLayout: 'auto', partitionsCardsMax: 8 });
  });

  it('an invalid override keeps the deployed value', () => {
    const deployed = {
      ...DEFAULT_CONFIG,
      links: { ...DEFAULT_CONFIG.links, grafana: 'http://g/' },
    };
    const merged = applyOverrides(deployed, { links: { grafana: 'ftp://x' } });
    expect(merged.links.grafana).toBe('http://g/');
  });

  it.each([
    ['clusterName', { clusterName: '  ' }, (c: typeof DEFAULT_CONFIG) => c.clusterName, 'atlas-2'],
    [
      'partitionsLayout',
      { slurm: { partitionsLayout: 'grid' } },
      (c: typeof DEFAULT_CONFIG) => c.slurm.partitionsLayout,
      'table',
    ],
    [
      'partitionsCardsMax',
      { slurm: { partitionsCardsMax: 0 } },
      (c: typeof DEFAULT_CONFIG) => c.slurm.partitionsCardsMax,
      9,
    ],
  ])('an invalid %s override keeps the deployed value', (_name, override, read, expected) => {
    const deployed = {
      ...DEFAULT_CONFIG,
      clusterName: 'atlas-2',
      slurm: { partitionsLayout: 'table' as const, partitionsCardsMax: 9 },
    };
    expect(read(applyOverrides(deployed, override as never))).toBe(expected);
  });

  it('a valid override equal to the built-in default wins over a different deployed value', () => {
    const deployed = {
      ...DEFAULT_CONFIG,
      links: { ...DEFAULT_CONFIG.links, grafana: 'http://g/' },
    };
    const merged = applyOverrides(deployed, { links: { grafana: DEFAULT_CONFIG.links.grafana } });
    expect(merged.links.grafana).toBe('http://mg1:3000/d/bb-node/node');
  });

  it('configFile round-trips through validateConfig with no warning', () => {
    const config = applyOverrides(DEFAULT_CONFIG, {
      clusterName: 'orion',
      slurm: { partitionsLayout: 'table', partitionsCardsMax: 6 },
    });
    const text = configFile(config);
    expect(JSON.parse(text).slurm.partitionsCardsMax).toBe('6');
    expect(validateConfig(JSON.parse(text))).toEqual({ config, warning: null });
  });

  it('saves, loads and clears the overrides', () => {
    saveOverrides({ clusterName: 'orion' });
    expect(loadOverrides()).toEqual({ clusterName: 'orion' });
    clearOverrides();
    expect(loadOverrides()).toEqual({});
  });

  it('loadOverrides survives a throwing localStorage', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(loadOverrides()).toEqual({});
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(() => saveOverrides({ clusterName: 'x' })).not.toThrow();
    expect(() => clearOverrides()).not.toThrow();
  });
});
