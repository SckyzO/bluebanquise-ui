import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useKeptChoice } from '../../app/keptChoice';
import { DEFAULT_MAPS, type Config, type MapLayoutSetting } from '../../config';
import { MODE_LABELS, mapsSiteKey, offeredModes, startMode, type MapMode } from './modes';

const KEY = 'bbui.map.overview';

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

it('names each mode', () => {
  expect(MODE_LABELS).toEqual({
    hosts: 'Hosts',
    marks: 'Marks',
    racks: 'Racks',
    bars: 'Bars',
    dots: 'Dots',
  });
});

describe('the modes of the map, with the default site', () => {
  it.each<[number, boolean, MapMode[], MapMode]>([
    [20, true, ['hosts', 'marks'], 'hosts'],
    [60, true, ['hosts', 'marks'], 'hosts'],
    [61, true, ['hosts', 'marks', 'racks', 'bars'], 'marks'],
    [200, true, ['hosts', 'marks', 'racks', 'bars'], 'marks'],
    [61, false, ['hosts', 'marks', 'bars'], 'marks'],
    [200, false, ['hosts', 'marks', 'bars'], 'marks'],
    [201, true, ['marks', 'racks', 'bars'], 'marks'],
    [1000, true, ['marks', 'racks', 'bars'], 'marks'],
    [201, false, ['marks', 'bars'], 'marks'],
    [1000, false, ['marks', 'bars'], 'marks'],
    [1001, true, ['marks', 'racks', 'bars', 'dots'], 'racks'],
    [1001, false, ['marks', 'racks', 'bars', 'dots'], 'racks'],
  ])('at %i hosts, racks %s, on the Overview', (hosts, hasRacks, offered, start) => {
    expect(offeredModes(hosts, hasRacks, true, DEFAULT_MAPS, 'overview')).toEqual(offered);
    expect(startMode(hosts, hasRacks, true, DEFAULT_MAPS, 'overview')).toBe(start);
  });

  it('offers neither view by rack with no line to draw', () => {
    for (const hosts of [488, 10_000]) {
      expect(offeredModes(hosts, true, false, DEFAULT_MAPS, 'overview')).toEqual(['marks']);
      expect(startMode(hosts, true, false, DEFAULT_MAPS, 'overview')).toBe('marks');
    }
    const asked: Config['maps'] = { ...DEFAULT_MAPS, layout: 'racks' };
    expect(startMode(10_000, true, false, asked, 'overview')).toBe('marks');
  });

  it('never offers Hosts on Slurm', () => {
    expect(offeredModes(60, true, true, DEFAULT_MAPS, 'slurm')).toEqual(['marks']);
    expect(startMode(60, true, true, DEFAULT_MAPS, 'slurm')).toBe('marks');
    expect(offeredModes(200, true, true, DEFAULT_MAPS, 'slurm')).toEqual([
      'marks',
      'racks',
      'bars',
    ]);
    expect(offeredModes(1000, true, true, DEFAULT_MAPS, 'slurm')).not.toContain('dots');
    expect(offeredModes(1001, true, true, DEFAULT_MAPS, 'slurm').at(-1)).toBe('dots');
  });

  it('starts in Dots where the site asks for it and the size offers it', () => {
    const asked: Config['maps'] = { ...DEFAULT_MAPS, layout: 'dots' };
    expect(startMode(1001, true, true, asked, 'overview')).toBe('dots');
    expect(startMode(1000, true, true, asked, 'overview')).toBe('marks');
    expect(startMode(60, true, true, asked, 'overview')).toBe('hosts');
  });

  it('keeps a tile per rack for what is above the tiles per host', () => {
    // A site may set the last mark per host below the last tile per host.
    const maps: Config['maps'] = { layout: 'auto', hostsMax: 200, marksMax: 100 };
    expect(offeredModes(150, true, true, maps, 'overview')).toEqual(['hosts', 'marks']);
    expect(startMode(150, true, true, maps, 'overview')).toBe('hosts');
  });
});

describe('the site and the browser, at 488 hosts', () => {
  const show = (layout: MapLayoutSetting = 'auto') =>
    renderHook(
      ({ layout, hosts }) => {
        const maps = { ...DEFAULT_MAPS, layout };
        return useKeptChoice({
          key: KEY,
          site: mapsSiteKey(maps),
          offered: offeredModes(hosts, true, true, maps, 'overview'),
          start: startMode(hosts, true, true, maps, 'overview'),
        });
      },
      { initialProps: { layout, hosts: 488 } }
    );
  type Shown = ReturnType<typeof show>;
  const view = ({ result }: Shown) => result.current[0];
  const choose = ({ result }: Shown, mode: MapMode) => act(() => result.current[1](mode));

  it('starts as the site says', () => {
    expect(view(show('bars'))).toBe('bars');
  });

  it('starts as with auto when the site asks for a mode not offered here', () => {
    expect(view(show('hosts'))).toBe('marks');
  });

  it('keeps the choice over the site, after a reload too', () => {
    const page = show('bars');
    choose(page, 'marks');
    expect(view(page)).toBe('marks');
    page.unmount();
    expect(view(show('bars'))).toBe('marks');
  });

  it('starts again from the site when the site changes its setting', () => {
    const page = show('bars');
    choose(page, 'marks');
    page.rerender({ layout: 'racks', hosts: 488 });
    expect(view(page)).toBe('racks');
  });

  it('keeps nothing once the choice is where the view starts', () => {
    const page = show();
    choose(page, 'racks');
    choose(page, 'marks');
    expect(view(page)).toBe('marks');
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it('ignores a choice this size does not offer, and finds it again', () => {
    const page = show();
    choose(page, 'racks');
    page.rerender({ layout: 'auto', hosts: 40 });
    expect(view(page)).toBe('hosts');
    page.unmount();
    const reloaded = show();
    reloaded.rerender({ layout: 'auto', hosts: 40 });
    expect(view(reloaded)).toBe('hosts');
    reloaded.rerender({ layout: 'auto', hosts: 488 });
    expect(view(reloaded)).toBe('racks');
  });

  it('takes a mode it does not know as no choice', () => {
    localStorage.setItem(KEY, JSON.stringify({ layout: 'rings', site: mapsSiteKey(DEFAULT_MAPS) }));
    expect(view(show())).toBe('marks');
  });

  it('changes the view when the storage cannot be written, until a reload', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota');
    });
    const page = show();
    choose(page, 'racks');
    expect(view(page)).toBe('racks');
    page.unmount();
    expect(view(show())).toBe('marks');
  });
});
