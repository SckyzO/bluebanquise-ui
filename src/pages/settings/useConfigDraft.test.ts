import { act, renderHook } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { beforeEach, describe, expect, it } from 'vitest';
import { ConfigOverridesProvider } from '../../app/ConfigOverridesProvider';
import { DEFAULT_CONFIG, LIVE_DEFAULTS } from '../../config';
import { CUSTOM_LINKS, draftFromStyle, styleFromDraft, useConfigDraft } from './useConfigDraft';

beforeEach(() => localStorage.clear());

const wrapper = ({ children }: { children: ReactNode }) =>
  createElement(ConfigOverridesProvider, {
    loaded: { config: DEFAULT_CONFIG, warning: null },
    children,
  });
const draft = () => renderHook(() => useConfigDraft(), { wrapper });
const stored = (key: string) => JSON.parse(localStorage.getItem(key) ?? 'null') as unknown;
const outside = (key: string, value: unknown) => {
  localStorage.setItem(key, JSON.stringify(value));
  act(() => {
    window.dispatchEvent(new StorageEvent('storage', { key }));
  });
};

describe('useConfigDraft', () => {
  it('editing a field changes the draft, not the applied config', () => {
    const { result } = draft();
    expect(result.current.dirty).toBe(false);
    act(() => result.current.set('clusterName', 'orion'));
    expect(result.current.draft.clusterName).toBe('orion');
    expect(result.current.dirty).toBe(true);
    expect(localStorage.getItem('bbui.config')).toBeNull();
  });

  it('shows a link that is not set as an empty field, and spaces in it are no change', () => {
    const { result } = renderHook(() => useConfigDraft(), {
      wrapper: ({ children }: { children: ReactNode }) =>
        createElement(ConfigOverridesProvider, {
          loaded: { config: LIVE_DEFAULTS, warning: null },
          children,
        }),
    });
    expect(result.current.draft['links.grafana']).toBe('');
    act(() => result.current.set('links.grafana', ' '));
    expect(result.current.errors).toEqual({});
    expect(result.current.dirty).toBe(false);
  });

  it('saves an emptied link as none', () => {
    const { result } = draft();
    act(() => result.current.set('links.grafana', ''));
    expect(result.current.errors).toEqual({});
    act(() => void result.current.save());
    expect(stored('bbui.config')).toEqual({ links: { grafana: null } });
    expect(result.current.draft['links.grafana']).toBe('');
    expect(result.current.dirty).toBe(false);
  });

  it('typing the applied value back leaves the draft clean', () => {
    const { result } = draft();
    act(() => result.current.set('clusterName', 'orion'));
    act(() => result.current.set('clusterName', DEFAULT_CONFIG.clusterName));
    expect(result.current.dirty).toBe(false);
  });

  it('save applies the overrides together', () => {
    const { result } = draft();
    act(() => {
      result.current.set('clusterName', 'orion');
      result.current.set('slurm.partitionsLayout', 'table');
      result.current.set('slurm.partitionsCardsMax', '12');
      result.current.set('slurm.outOfProduction', 'reason');
      result.current.set('links.grafana', ' http://g:3000 ');
    });
    act(() => result.current.save());
    expect(stored('bbui.config')).toEqual({
      clusterName: 'orion',
      links: { grafana: 'http://g:3000' },
      slurm: { partitionsLayout: 'table', partitionsCardsMax: 12, outOfProduction: 'reason' },
    });
    expect(result.current.dirty).toBe(false);
    expect(result.current.draft.clusterName).toBe('orion');
    expect(result.current.draft['links.grafana']).toBe('http://g:3000');
  });

  it('save does nothing while a field has an error', () => {
    const { result } = draft();
    act(() => {
      result.current.set('clusterName', 'orion');
      result.current.set('links.grafana', 'ftp://nope');
    });
    expect(result.current.errors['links.grafana']).toBe('Enter an http or https URL');
    act(() => result.current.save());
    expect(localStorage.getItem('bbui.config')).toBeNull();
    expect(result.current.dirty).toBe(true);
  });

  it('refuses a name that is blank', () => {
    const { result } = draft();
    act(() => {
      result.current.set('clusterName', '  ');
    });
    expect(result.current.errors.clusterName).toBe('Enter a name');
  });

  it('tells a blank expression to enter one, and a long one to be shorter', () => {
    const { result } = draft();
    act(() => result.current.set('kpis.cpuAllocated', '   '));
    expect(result.current.errors['kpis.cpuAllocated']).toBe('Enter an expression');
    act(() => result.current.set('kpis.cpuAllocated', 'x'.repeat(1001)));
    expect(result.current.errors['kpis.cpuAllocated']).toBe(
      'Use an expression of at most 1000 characters'
    );
  });

  it('discard restores the applied values', () => {
    const { result } = draft();
    act(() => {
      result.current.set('clusterName', 'orion');
    });
    act(() => result.current.discard());
    expect(result.current.dirty).toBe(false);
    expect(result.current.draft.clusterName).toBe(DEFAULT_CONFIG.clusterName);
  });

  it('an outside change while clean updates the draft', () => {
    const { result } = draft();
    outside('bbui.config', { clusterName: 'elsewhere' });
    expect(result.current.draft.clusterName).toBe('elsewhere');
    expect(result.current.dirty).toBe(false);
  });

  it('an outside change while dirty keeps what is typed and updates the other fields', () => {
    const { result } = draft();
    act(() => result.current.set('clusterName', 'orion'));
    outside('bbui.config', { clusterName: 'elsewhere', links: { grafana: 'http://g:3000' } });
    expect(result.current.draft.clusterName).toBe('orion');
    expect(result.current.draft['links.grafana']).toBe('http://g:3000');
    expect(result.current.dirty).toBe(true);
  });

  it('backToDeployed clears the overrides and what was typed', () => {
    const { result } = draft();
    act(() => {
      result.current.set('clusterName', 'orion');
    });
    act(() => result.current.save());
    act(() => result.current.set('clusterName', 'again'));
    act(() => result.current.backToDeployed());
    expect(localStorage.getItem('bbui.config')).toBeNull();
    expect(result.current.draft.clusterName).toBe(DEFAULT_CONFIG.clusterName);
    expect(result.current.dirty).toBe(false);
  });

  describe('overview', () => {
    it('holds both values as text, and saves a number and a boolean', () => {
      const { result } = draft();
      expect(result.current.draft['overview.downRedPercent']).toBe('5');
      expect(result.current.draft['overview.downRedRack']).toBe('true');
      act(() => {
        result.current.set('overview.downRedPercent', '10');
        result.current.set('overview.downRedRack', 'false');
      });
      expect(result.current.changed).toEqual(['overview.downRedPercent', 'overview.downRedRack']);
      act(() => void result.current.save());
      expect(stored('bbui.config')).toEqual({
        overview: { downRedPercent: 10, downRedRack: false },
      });
    });

    it('holds how the first row starts as text, and saves each in its own type', () => {
      const { result } = draft();
      const { draft: held } = result.current;
      expect(held['overview.tilesLook']).toBe('bars');
      expect(held['overview.cpuGpuTile']).toBe('true');
      expect(held['overview.tilesColor']).toBe('all');
      expect(held['overview.needsRows']).toBe('auto');
      act(() => {
        result.current.set('overview.tilesLook', 'rings-compact');
        result.current.set('overview.cpuGpuTile', 'false');
        result.current.set('overview.tilesColor', 'none');
        result.current.set('overview.needsRows', '5');
      });
      act(() => void result.current.save());
      expect(stored('bbui.config')).toEqual({
        overview: {
          tilesLook: 'rings-compact',
          cpuGpuTile: false,
          tilesColor: 'none',
          needsRows: 5,
        },
      });
    });

    it('goes back from a number of rows to those of the window', () => {
      const { result } = draft();
      act(() => result.current.set('overview.needsRows', '10'));
      act(() => void result.current.save());
      expect(stored('bbui.config')).toEqual({ overview: { needsRows: 10 } });
      act(() => result.current.set('overview.needsRows', 'auto'));
      act(() => void result.current.save());
      expect(stored('bbui.config')).toEqual({ overview: { needsRows: 'auto' } });
    });

    it('holds the map, the lines and each form as text, and saves each in its own type', () => {
      const { result } = draft();
      const { draft: held } = result.current;
      expect(held['overview.map']).toBe('true');
      expect(held['overview.widgets']).toBe('[["load","happened"]]');
      expect(held['overview.forms.queue']).toBe('partitions');
      act(() => {
        result.current.set('overview.map', 'false');
        result.current.set('overview.widgets', '[["load","happened"],["queue"]]');
        result.current.set('overview.forms.queue', 'reasons');
      });
      expect(result.current.changeCount).toBe(3);
      act(() => void result.current.save());
      // The other forms are not written: they follow the deployed ones.
      expect(stored('bbui.config')).toEqual({
        overview: {
          map: false,
          widgets: [['load', 'happened'], ['queue']],
          forms: { queue: 'reasons' },
        },
      });
      expect(result.current.dirty).toBe(false);
      act(() => result.current.set('overview.forms.storage', 'curves'));
      act(() => void result.current.save());
      expect(stored('bbui.config')).toMatchObject({
        overview: { map: false, forms: { queue: 'reasons', storage: 'curves' } },
      });
      expect(result.current.draft['overview.forms.queue']).toBe('reasons');
    });
  });

  describe('cluster map', () => {
    it('holds the three values as text, and saves a layout and two numbers', () => {
      const { result } = draft();
      expect(result.current.draft['maps.layout']).toBe('auto');
      expect(result.current.draft['maps.hostsMax']).toBe('60');
      expect(result.current.draft['maps.marksMax']).toBe('1000');
      act(() => {
        result.current.set('maps.layout', 'racks');
        result.current.set('maps.hostsMax', '020');
        result.current.set('maps.marksMax', '500');
      });
      expect(result.current.changed).toEqual(['maps.layout', 'maps.hostsMax', 'maps.marksMax']);
      act(() => void result.current.save());
      expect(stored('bbui.config')).toEqual({
        maps: { layout: 'racks', hostsMax: 20, marksMax: 500 },
      });
    });
  });

  describe('operations', () => {
    it('starts from the applied thresholds', () => {
      const { result } = draft();
      expect(result.current.draft['operations.stormWindowMin']).toBe('5');
      expect(result.current.draft['operations.ageRedMin']).toBe('120');
    });

    it('changed lists the fields that differ from what is applied, in the draft field order', () => {
      const { result } = draft();
      expect(result.current.changed).toEqual([]);
      act(() => {
        result.current.set('operations.ageRedMin', '300');
        result.current.set('links.grafana', ' https://grafana.example.org ');
        result.current.set('clusterName', 'Lab');
      });
      expect(result.current.changed).toEqual([
        'clusterName',
        'links.grafana',
        'operations.ageRedMin',
      ]);
      expect(result.current.dirty).toBe(true);
    });

    it('a field edited back to its applied value is not in changed', () => {
      const { result } = draft();
      const applied = result.current.draft['operations.ageRedMin'];
      act(() => result.current.set('operations.ageRedMin', '300'));
      expect(result.current.changed).toEqual(['operations.ageRedMin']);
      act(() => result.current.set('operations.ageRedMin', applied));
      expect(result.current.changed).toEqual([]);
      expect(result.current.dirty).toBe(false);
    });

    it('leaves the range of an Operations value to its input', () => {
      const { result } = draft();
      act(() => result.current.set('operations.stormWindowMin', '61'));
      expect(result.current.errors['operations.stormWindowMin']).toBeUndefined();
    });

    it.each([
      ['operations.ageAmberMin', '120', 'Enter a number below the red age'],
      ['operations.ageRedMin', '30', 'Enter a number above the amber age'],
    ])('an amber age not below the red one is an error on %s', (field, text, message) => {
      const { result } = draft();
      act(() => result.current.set(field, text));
      expect(result.current.errors[field]).toBe(message);
      act(() => result.current.save());
      expect(localStorage.getItem('bbui.config')).toBeNull();
    });

    it('clears the error once the pair is in order again', () => {
      const { result } = draft();
      act(() => result.current.set('operations.ageAmberMin', '200'));
      expect(result.current.errors['operations.ageAmberMin']).toBeDefined();
      act(() => result.current.set('operations.ageRedMin', '300'));
      expect(result.current.errors).toEqual({});
    });

    it('save stores the thresholds as numbers', () => {
      const { result } = draft();
      act(() => {
        result.current.set('operations.stormWindowMin', '10');
        result.current.set('operations.ageAmberMin', '45');
      });
      act(() => result.current.save());
      expect(stored('bbui.config')).toEqual({
        operations: { stormWindowMin: 10, ageAmberMin: 45 },
      });
      expect(result.current.dirty).toBe(false);
    });

    it('back to deployed clears the thresholds', () => {
      const { result } = draft();
      act(() => result.current.set('operations.noUpdateMin', '60'));
      act(() => result.current.save());
      act(() => result.current.backToDeployed());
      expect(localStorage.getItem('bbui.config')).toBeNull();
      expect(result.current.draft['operations.noUpdateMin']).toBe('120');
    });
  });

  describe('node map style', () => {
    const MIX = 'nodeMapStyle.slurm.mix';
    const ALLOC = 'nodeMapStyle.slurm.alloc';

    it('an edited state makes the draft dirty, and save writes overrides.nodeMapStyle with the edits only', () => {
      const { result } = draft();
      expect(result.current.draft['nodeMapStyle.preset']).toBe('bluebanquise');
      expect(result.current.draft[MIX]).toBe('success half square');
      act(() => result.current.set(MIX, 'orange solid circle'));
      expect(result.current.dirty).toBe(true);
      expect(styleFromDraft(result.current.draft).states).toEqual({
        slurm: { mix: { intent: 'orange', fill: 'solid', shape: 'circle' } },
      });
      expect(localStorage.getItem('bbui.config')).toBeNull();
      act(() => result.current.save());
      expect(stored('bbui.config')).toEqual({
        nodeMapStyle: {
          preset: 'bluebanquise',
          states: { slurm: { mix: { intent: 'orange', fill: 'solid', shape: 'circle' } } },
        },
      });
      expect(result.current.dirty).toBe(false);
      expect(result.current.draft[MIX]).toBe('orange solid circle');
    });

    it('a preset switch saves the preset alone', () => {
      const { result } = draft();
      const next = draftFromStyle({ preset: 'colorblind', states: {} });
      act(() => {
        for (const [field, text] of Object.entries(next)) result.current.set(field, text);
      });
      act(() => result.current.save());
      expect(stored('bbui.config')).toEqual({ nodeMapStyle: { preset: 'colorblind', states: {} } });
    });

    it('an identical pair is an error on both fields, and save refuses', () => {
      const { result } = draft();
      act(() => result.current.set(MIX, 'success solid square'));
      expect(result.current.errors[MIX]).toBe('Looks the same as Allocated');
      expect(result.current.errors[ALLOC]).toBe('Looks the same as Mixed');
      act(() => result.current.save());
      expect(localStorage.getItem('bbui.config')).toBeNull();
      expect(result.current.dirty).toBe(true);
    });

    describe('a pair inherited from the deployed style', () => {
      const IDLE = 'nodeMapStyle.slurm.idle';
      const inherited = () =>
        renderHook(() => useConfigDraft(), {
          wrapper: ({ children }: { children: ReactNode }) =>
            createElement(ConfigOverridesProvider, {
              loaded: {
                config: {
                  ...DEFAULT_CONFIG,
                  nodeMapStyle: {
                    preset: 'bluebanquise',
                    states: {
                      slurm: { mix: { intent: 'success', fill: 'solid', shape: 'square' } },
                    },
                  },
                },
                warning: null,
              },
              children,
            }),
        });

      it('blocks saving a style edit of another state', () => {
        const { result } = inherited();
        act(() => result.current.set(IDLE, 'orange solid circle'));
        expect(result.current.errors[MIX]).toBe('Looks the same as Allocated');
        expect(result.current.errors[ALLOC]).toBe('Looks the same as Mixed');
        act(() => result.current.save());
        expect(localStorage.getItem('bbui.config')).toBeNull();
        expect(result.current.dirty).toBe(true);
      });

      it('lets a non-style edit save, and writes no nodeMapStyle', () => {
        const { result } = inherited();
        act(() => result.current.set('clusterName', 'orion'));
        expect(result.current.errors).toEqual({});
        act(() => result.current.save());
        expect(stored('bbui.config')).toEqual({ clusterName: 'orion' });
      });
    });

    it('a color-alone pair is no error', () => {
      const { result } = draft();
      act(() => result.current.set(MIX, 'teal solid square'));
      expect(result.current.errors).toEqual({});
      act(() => result.current.set(MIX, 'info solid square'));
      expect(result.current.errors).toEqual({});
      expect(result.current.dirty).toBe(true);
    });

    it('discard drops the style edits', () => {
      const { result } = draft();
      act(() => result.current.set(MIX, 'orange solid circle'));
      act(() => result.current.discard());
      expect(result.current.dirty).toBe(false);
      expect(result.current.draft[MIX]).toBe('success half square');
    });

    it('backToDeployed clears the style override', () => {
      const { result } = draft();
      act(() => result.current.set(MIX, 'orange solid circle'));
      act(() => result.current.save());
      expect(stored('bbui.config')).not.toBeNull();
      act(() => result.current.set(ALLOC, 'orange solid diamond'));
      act(() => result.current.backToDeployed());
      expect(localStorage.getItem('bbui.config')).toBeNull();
      expect(result.current.draft[MIX]).toBe('success half square');
      expect(result.current.draft[ALLOC]).toBe('success solid square');
      expect(result.current.dirty).toBe(false);
    });
  });

  it('saves the verdict color as a hosts override', () => {
    const { result } = draft();
    expect(result.current.draft['hosts.verdictColor']).toBe('risk');
    act(() => result.current.set('hosts.verdictColor', 'amber'));
    act(() => result.current.save());
    expect(stored('bbui.config')).toEqual({ hosts: { verdictColor: 'amber' } });
  });

  describe('custom links', () => {
    const text = (links: object[]) => JSON.stringify(links);
    const row = { name: '', url: 'https://', icon: 'link', operatorsOnly: false };

    it('a new row makes the draft dirty and invalid until it has a name and a URL', () => {
      const { result } = draft();
      expect(result.current.draft[CUSTOM_LINKS]).toBe('[]');
      act(() => result.current.set(CUSTOM_LINKS, text([row])));
      expect(result.current.dirty).toBe(true);
      // They wait until each field is left, and count all the same.
      const noName = { 'customLinks.0.name': 'Enter a name' };
      const noUrl = { 'customLinks.0.url': 'Enter an http or https URL' };
      expect(result.current.errors).toEqual({});
      expect(result.current.allErrors).toEqual({ ...noName, ...noUrl });
      expect(result.current.save()).toBe(false);
      act(() => result.current.leave('customLinks.0.name'));
      expect(result.current.errors).toEqual(noName);
      act(() => result.current.showErrors());
      expect(result.current.errors).toEqual({ ...noName, ...noUrl });
      act(() => result.current.set(CUSTOM_LINKS, text([{ ...row, name: 'x'.repeat(41) }])));
      expect(result.current.errors['customLinks.0.name']).toBe('Use at most 40 characters');
      act(() =>
        result.current.set(CUSTOM_LINKS, text([{ ...row, name: 'Wiki', url: 'https://w.example' }]))
      );
      expect(result.current.errors).toEqual({});
      expect(result.current.dirty).toBe(true);
    });

    it('adding then removing a row leaves the draft clean', () => {
      const { result } = draft();
      act(() => result.current.set(CUSTOM_LINKS, text([row])));
      act(() => result.current.set(CUSTOM_LINKS, '[]'));
      expect(result.current.dirty).toBe(false);
      expect(result.current.errors).toEqual({});
    });

    it('keeps a typed space in the draft, and compares and judges the trimmed text', () => {
      const { result } = draft();
      const wiki = { name: 'Wiki', url: 'https://w.example', icon: 'link', operatorsOnly: false };
      act(() => result.current.set(CUSTOM_LINKS, text([wiki])));
      act(() => result.current.save());
      act(() => result.current.set(CUSTOM_LINKS, text([{ ...wiki, name: 'Wiki ' }])));
      expect(JSON.parse(result.current.draft[CUSTOM_LINKS])[0].name).toBe('Wiki ');
      expect(result.current.dirty).toBe(false);
      act(() => result.current.set(CUSTOM_LINKS, text([{ ...wiki, name: '   ' }])));
      expect(result.current.errors['customLinks.0.name']).toBe('Enter a name');
    });

    it('save writes overrides.customLinks, names trimmed', () => {
      const { result } = draft();
      act(() =>
        result.current.set(
          CUSTOM_LINKS,
          text([{ name: '  Wiki ', url: ' https://w.example ', icon: 'link', operatorsOnly: true }])
        )
      );
      act(() => result.current.save());
      expect(stored('bbui.config')).toEqual({
        customLinks: [
          { name: 'Wiki', url: 'https://w.example', icon: 'link', operatorsOnly: true },
        ],
      });
      expect(result.current.dirty).toBe(false);
    });
  });
});
