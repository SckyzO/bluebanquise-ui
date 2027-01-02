import { act, renderHook } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CHOICE_KEYS, OVERVIEW_CHOICE_KEYS } from '../../app/keptChoice';
import { ConfigContext, DEFAULT_CONFIG, type OverviewConfig } from '../../config';
import { isCompact, OverviewChoicesProvider, useOverviewChoices } from './overviewChoices';

beforeEach(() => localStorage.clear());

const STARTS = {
  ...({ look: 'bars', cpuGpuTile: true, tilesColor: 'all', needsRows: 'auto' } as const),
  map: true,
  widgets: [['load', 'happened']],
  forms: { queue: 'partitions', plans: 'timeline', storage: 'bars' },
} as const;
const OTHERS = {
  ...({ look: 'rings', cpuGpuTile: false, tilesColor: 'alerts', needsRows: 5 } as const),
  map: false,
  widgets: [['happened'], ['load']],
  forms: { queue: 'reasons', plans: 'list', storage: 'curves' },
} as const;

/** The choices on a site whose config.json says `over`. */
function open(over: Partial<OverviewConfig> = {}) {
  const config = { ...DEFAULT_CONFIG, overview: { ...DEFAULT_CONFIG.overview, ...over } };
  return renderHook(() => useOverviewChoices(), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <ConfigContext value={{ config, warning: null }}>
        {createElement(OverviewChoicesProvider, null, children)}
      </ConfigContext>
    ),
  });
}
/** Whether the choices of each drawer are kept. */
const areKept = (look: boolean, widgets: boolean) => ({
  ofLook: { isKept: look },
  ofWidgets: { isKept: widgets },
});
const NONE_KEPT = areKept(false, false);
const kept = () => CHOICE_KEYS.filter((key) => localStorage.getItem(key));

describe('the choices of the Overview', () => {
  it('start with those of the site', () => {
    expect(open().result.current).toMatchObject({ ...STARTS, ...NONE_KEPT });
    const site = {
      tilesLook: 'rings',
      cpuGpuTile: false,
      tilesColor: 'alerts',
      needsRows: 5,
      map: false,
      widgets: [['happened'], ['load']],
      forms: { queue: 'reasons', plans: 'list', storage: 'curves' },
    } as const;
    expect(open(site).result.current).toMatchObject({ ...OTHERS, ...NONE_KEPT });
  });

  it('change at once, are kept, and go back to those of the site', () => {
    const { result, unmount } = open();
    act(() => result.current.set(OTHERS));
    expect(result.current).toMatchObject({ ...OTHERS, ...areKept(true, true) });
    unmount();
    const again = open().result;
    expect(again.current).toMatchObject({ ...OTHERS, ...areKept(true, true) });
    // Each drawer gives its own back, and leaves those of the other.
    act(() => again.current.ofLook.forget());
    const { look, cpuGpuTile, tilesColor, needsRows } = STARTS;
    expect(again.current).toMatchObject({
      ...{ ...OTHERS, look, cpuGpuTile, tilesColor, needsRows },
      ...areKept(false, true),
    });
    act(() => again.current.set(OTHERS));
    act(() => again.current.ofWidgets.forget());
    const { map, widgets, forms } = STARTS;
    expect(again.current).toMatchObject({
      ...{ ...OTHERS, map, widgets, forms },
      ...areKept(true, false),
    });
    act(() => again.current.ofLook.forget());
    expect(again.current).toMatchObject({ ...STARTS, ...NONE_KEPT });
    expect(kept()).toEqual([]);
  });

  it.each([
    ['look', { look: 'rings' }],
    ['look', { cpuGpuTile: false }],
    ['look', { tilesColor: 'none' }],
    ['look', { needsRows: 5 }],
    ['widgets', { map: false }],
    ['widgets', { widgets: [] }],
    ['widgets', { forms: { queue: 'reasons', plans: 'timeline', storage: 'bars' } }],
    ['widgets', { forms: { queue: 'partitions', plans: 'list', storage: 'bars' } }],
    ['widgets', { forms: { queue: 'partitions', plans: 'timeline', storage: 'curves' } }],
  ] as const)('are kept one by one, by the drawer of the %s: %j', (drawer, one) => {
    const { result } = open();
    act(() => result.current.set(one));
    expect(result.current).toMatchObject({
      ...{ ...STARTS, ...one },
      ...areKept(drawer === 'look', drawer === 'widgets'),
    });
    expect(kept()).toHaveLength(1);
    act(() => result.current.set(STARTS));
    expect(result.current).toMatchObject(NONE_KEPT);
    expect(kept()).toEqual([]);
  });

  it('go when the site changes the value they were made against, and only then', () => {
    const { result, unmount } = open({ needsRows: 5 });
    act(() => result.current.set({ needsRows: 10, tilesColor: 'none' }));
    unmount();
    expect(open({ needsRows: 5 }).result.current.needsRows).toBe(10);
    expect(open({ needsRows: 10 }).result.current).toMatchObject({
      needsRows: 10,
      tilesColor: 'none',
    });
    // 10 was chosen over 5: over 10, it is no choice any more.
    const later = open({ needsRows: 10 }).result;
    act(() => later.current.set({ needsRows: 5 }));
    expect(open({ needsRows: 5 }).result.current).toMatchObject({
      needsRows: 5,
      ...areKept(true, false),
    });
  });

  it('drop the 5 chosen when the site had 10, now that it follows the window', () => {
    localStorage.setItem(OVERVIEW_CHOICE_KEYS.needsRows, '{"layout":"5","site":"10"}');
    expect(open().result.current).toMatchObject({ needsRows: 'auto', ...NONE_KEPT });
    expect(open({ needsRows: 10 }).result.current).toMatchObject({
      needsRows: 5,
      ...areKept(true, false),
    });
  });

  it('follow the window on a site that gives a number', () => {
    const { result, unmount } = open({ needsRows: 10 });
    act(() => result.current.set({ needsRows: 'auto' }));
    unmount();
    expect(open({ needsRows: 10 }).result.current).toMatchObject({
      needsRows: 'auto',
      ...areKept(true, false),
    });
  });

  it('are those of the site for a look that this version does not have', () => {
    localStorage.setItem(OVERVIEW_CHOICE_KEYS.look, '{"layout":"donut","site":"bars"}');
    expect(open().result.current).toMatchObject({ look: 'bars', ...NONE_KEPT });
  });

  it('have the lines of the site again once the site changes them', () => {
    const { result, unmount } = open();
    act(() => result.current.set({ widgets: [['happened']] }));
    unmount();
    const site = open({ widgets: [['load'], ['happened']] }).result.current;
    expect(site).toMatchObject({ widgets: [['load'], ['happened']], ...NONE_KEPT });
  });

  it.each(['[["load"', '"load"', '["load"]', '{}'])(
    'have the lines of the site when those kept are broken: %s',
    (layout) => {
      const site = JSON.stringify(DEFAULT_CONFIG.overview.widgets);
      localStorage.setItem(OVERVIEW_CHOICE_KEYS.widgets, JSON.stringify({ layout, site }));
      expect(open().result.current).toMatchObject(STARTS);
      expect(open().result.current).toMatchObject(NONE_KEPT);
    }
  );

  it('keep the lines without a widget that this version does not have', () => {
    const site = JSON.stringify(DEFAULT_CONFIG.overview.widgets);
    const layout = '[["gone","happened"],["load"]]';
    localStorage.setItem(OVERVIEW_CHOICE_KEYS.widgets, JSON.stringify({ layout, site }));
    expect(open().result.current.widgets).toEqual([['happened'], ['load']]);
  });

  it('keep the form of a widget that is taken off, for when it is back', () => {
    const { result } = open({ widgets: [['queue']] });
    act(() => result.current.set({ forms: { queue: 'reasons' } }));
    act(() => result.current.set({ widgets: [] }));
    act(() => result.current.set({ widgets: [['load'], ['queue']] }));
    expect(result.current.forms).toEqual({ queue: 'reasons', plans: 'timeline', storage: 'bars' });
  });

  it('have the form of the site again once the site changes it, or for one not known', () => {
    const { result, unmount } = open();
    act(() => result.current.set({ forms: { queue: 'reasons' } }));
    unmount();
    expect(open().result.current.forms).toEqual({
      queue: 'reasons',
      plans: 'timeline',
      storage: 'bars',
    });
    localStorage.setItem('bbui.overview.form.queue', '{"layout":"pie","site":"partitions"}');
    expect(open().result.current).toMatchObject({ forms: STARTS.forms, ...NONE_KEPT });
    localStorage.setItem('bbui.overview.form.queue', '{"layout":"partitions","site":"reasons"}');
    expect(open().result.current).toMatchObject({ forms: STARTS.forms, ...NONE_KEPT });
    expect(
      open({ forms: { queue: 'reasons', plans: 'timeline', storage: 'bars' } }).result.current
    ).toMatchObject({
      forms: { queue: 'partitions' },
      ...areKept(false, true),
    });
  });

  it('leave the color chosen under the key of before', () => {
    for (const site of ['true', 'false']) {
      localStorage.setItem('bbui.overview.alertsRed', `{"layout":"true","site":"${site}"}`);
      expect(open().result.current).toMatchObject({ tilesColor: 'all', ...NONE_KEPT });
    }
  });

  it('work until a reload when the storage throws', () => {
    for (const method of ['getItem', 'setItem', 'removeItem'] as const) {
      vi.spyOn(Storage.prototype, method).mockImplementation(() => {
        throw new Error('denied');
      });
    }
    const { result } = open();
    act(() => result.current.set(OTHERS));
    expect(result.current).toMatchObject(OTHERS);
    act(() => {
      result.current.ofLook.forget();
      result.current.ofWidgets.forget();
    });
    expect(result.current).toMatchObject(STARTS);
    vi.restoreAllMocks();
  });

  it('know the compact looks', () => {
    expect((['bars', 'rings', 'mixed'] as const).some(isCompact)).toBe(false);
    expect((['bars-compact', 'rings-compact'] as const).every(isCompact)).toBe(true);
  });
});
