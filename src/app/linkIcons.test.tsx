import { renderHook, waitFor } from '@testing-library/react';
import { AArrowDown, BookOpen, ChartColumn, Link } from 'lucide-react';
import dynamicIconImports from 'lucide-react/dynamicIconImports';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// Each test gets a fresh module, so the full set is not loaded yet when it starts.
const fresh = async () => {
  vi.resetModules();
  return import('./linkIcons');
};

describe('link icons', () => {
  beforeEach(() => vi.resetModules());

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
    // The full set comes through its own module paths: the same icon, maybe not the same object.
    await waitFor(() => expect(result.current.displayName).toBe(AArrowDown.displayName));
  });

  it('an unknown name stays Link', async () => {
    const { useLinkIcon, loadAllIcons } = await fresh();
    const { result } = renderHook(() => useLinkIcon('no-such-icon'));
    await loadAllIcons();
    expect(result.current).toBe(Link);
  });

  it('loadAllIcons imports once, however many pickers call it', async () => {
    const { loadAllIcons } = await fresh();
    const first = loadAllIcons();
    expect(loadAllIcons()).toBe(first);
    expect(await first).toBe(await loadAllIcons());
  });

  it('the full set is keyed by lucide names, the short list included', async () => {
    const { loadAllIcons, LINK_ICONS } = await fresh();
    const all = await loadAllIcons();
    const names = Object.keys(all);
    expect(names.length).toBeGreaterThan(1500);
    expect(names.filter((name) => !(name in dynamicIconImports))).toEqual([]);
    for (const [name, icon] of Object.entries(LINK_ICONS)) {
      expect(all[name]?.displayName).toBe(icon.displayName);
    }
    // One name per icon: lucide's, not an alias.
    expect(all).not.toHaveProperty(['bar-chart-3']);
    expect(all).toHaveProperty(['arrow-down-0-1']);
    expect(all).not.toHaveProperty(['arrow-down-01']);
    expect(new Set(Object.values(all).map((icon) => icon.displayName)).size).toBe(names.length);
  });
});
