import { renderHook, waitFor } from '@testing-library/react';
import { AArrowDown, BookOpen, ChartColumn, Link, Zap } from 'lucide-react';
import dynamicIconImports from 'lucide-react/dynamicIconImports';
import { describe, expect, it, vi } from 'vitest';

// The full set is about 2,500 modules: loading it takes seconds, and more on a busy machine. The
// tests of the hook get a few icons in the same shape, keyed by module path, an alias included.
// The last test loads the real set.
vi.mock('./lucideIcons.a-l', async () => {
  const { AArrowDown, ChartColumn } = await import('lucide-react');
  const at = '/node_modules/lucide-react/dist/esm/icons';
  return {
    default: {
      [`${at}/a-arrow-down.mjs`]: AArrowDown,
      [`${at}/bar-chart-3.mjs`]: ChartColumn,
      [`${at}/chart-column.mjs`]: ChartColumn,
    },
  };
});
vi.mock('./lucideIcons.m-z', async () => {
  const { Zap } = await import('lucide-react');
  return { default: { '/node_modules/lucide-react/dist/esm/icons/zap.mjs': Zap } };
});

// Each test gets a fresh module, so the full set is not loaded yet when it starts.
const fresh = async () => {
  vi.resetModules();
  return import('./linkIcons');
};

// The real set took 6 s here, 11 s with one CPU capped at 0.45 as CI runs (CLAUDE.md, Tests).
const REAL_SET_TIMEOUT = 60_000;

describe('link icons', () => {
  it('LINK_ICONS has the 30 names, link first', async () => {
    const { LINK_ICONS, DEFAULT_LINK_ICON } = await fresh();
    const names = Object.keys(LINK_ICONS);
    expect(names).toHaveLength(30);
    expect(names[0]).toBe(DEFAULT_LINK_ICON);
    expect(DEFAULT_LINK_ICON).toBe('link');
    expect(LINK_ICONS['chart-column']).toBe(ChartColumn);
    // Every short-list name is a lucide name, as the full set and config.json spell it.
    for (const name of names) expect(dynamicIconImports).toHaveProperty([name]);
  });

  it('useLinkIcon gives the short-list icon at once', async () => {
    const { useLinkIcon } = await fresh();
    const { result } = renderHook(() => useLinkIcon('book-open'));
    expect(result.current).toBe(BookOpen);
  });

  it('a missing name gives Link', async () => {
    const { useLinkIcon } = await fresh();
    const { result } = renderHook(() => useLinkIcon(undefined));
    expect(result.current).toBe(Link);
  });

  it('a full-set name shows Link, then its icon once loaded', async () => {
    const { useLinkIcon } = await fresh();
    const { result } = renderHook(() => useLinkIcon('a-arrow-down'));
    expect(result.current).toBe(Link);
    await waitFor(() => expect(result.current).toBe(AArrowDown));
  });

  it('an unknown name stays Link', async () => {
    const { useLinkIcon, loadAllIcons } = await fresh();
    const { result } = renderHook(() => useLinkIcon('no-such-icon'));
    await loadAllIcons();
    expect(result.current).toBe(Link);
  });

  it('an alias draws the icon of its lucide name once the full set is loaded', async () => {
    const { useLinkIcon } = await fresh();
    const { result } = renderHook(() => [useLinkIcon('bar-chart-3'), useLinkIcon('chart-column')]);
    expect(result.current[0]).toBe(Link);
    await waitFor(() => expect(result.current[0]).toBe(ChartColumn));
    expect(result.current[1]).toBe(ChartColumn);
  });

  it('useIconName gives an alias its lucide name once loaded, other names as they are', async () => {
    const { useIconName } = await fresh();
    const { result } = renderHook(() => [
      useIconName('bar-chart-3'),
      useIconName('no-such-icon'),
      useIconName('link'),
    ]);
    expect(result.current).toEqual(['bar-chart-3', 'no-such-icon', 'link']);
    await waitFor(() => expect(result.current[0]).toBe('chart-column'));
    expect(result.current.slice(1)).toEqual(['no-such-icon', 'link']);
  });

  it('loadAllIcons imports once, however many pickers call it', async () => {
    const { loadAllIcons } = await fresh();
    const first = loadAllIcons();
    expect(loadAllIcons()).toBe(first);
    expect(await first).toBe(await loadAllIcons());
  });

  it('keys each icon once, by its file name, and drops the aliases', async () => {
    const { loadAllIcons } = await fresh();
    expect(await loadAllIcons()).toEqual({
      'a-arrow-down': AArrowDown,
      'chart-column': ChartColumn,
      zap: Zap,
    });
  });

  it(
    'the real full set is keyed by lucide names, the short list included',
    async () => {
      vi.doUnmock('./lucideIcons.a-l');
      vi.doUnmock('./lucideIcons.m-z');
      const { loadAllIcons, LINK_ICONS, useLinkIcon } = await fresh();
      const all = await loadAllIcons();
      const names = Object.keys(all);
      expect(names.length).toBeGreaterThan(1500);
      expect(names.filter((name) => !(name in dynamicIconImports))).toEqual([]);
      // The set comes through its own module paths: the same icon, maybe not the same object.
      for (const [name, icon] of Object.entries(LINK_ICONS)) {
        expect(all[name]?.displayName).toBe(icon.displayName);
      }
      // One name per icon in the grid: lucide's, not an alias. An alias still draws its icon.
      const { result } = renderHook(() => useLinkIcon('bar-chart-3'));
      await waitFor(() => expect(result.current.displayName).toBe('ChartColumn'));
      expect(all).not.toHaveProperty(['bar-chart-3']);
      expect(all).toHaveProperty(['arrow-down-0-1']);
      expect(all).not.toHaveProperty(['arrow-down-01']);
      expect(new Set(Object.values(all).map((icon) => icon.displayName)).size).toBe(names.length);
    },
    REAL_SET_TIMEOUT
  );
});
