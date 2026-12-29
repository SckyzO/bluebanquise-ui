import { nodeGridStateClass } from '@sckyzo/cosmos-react';
import { act, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_APPEARANCE } from '../../app/appearance';
import { PreferencesContext } from '../../app/preferencesContext';
import { DEFAULT_PREFERENCES } from '../../app/preferences';
import { ConfigContext, DEFAULT_CONFIG } from '../../config';
import type { Host, Snapshot } from '../../data/model';
import { makeHosts } from '../../pages/operations/fixtures/ops';
import { renderOn } from './fixtures/render';
import type { PresetId } from '../nodeMapStyle';
import { RackMap } from './RackMap';
import { TileFace } from './TileFace';

vi.mock('./TileFace', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./TileFace')>();
  // One face per tile, drawn when its tile is: it counts the tiles drawn again.
  return { TileFace: vi.fn(actual.TileFace) };
});

afterEach(() => vi.clearAllMocks());

// The legend's samples are faces too, with a size of their own.
const tilesDrawn = () =>
  vi.mocked(TileFace).mock.calls.filter(([props]) => props.className === undefined).length;

const island = { island: 'Iceberg 2' };
const rack = (nodeset: string, name: string, over: Partial<Host> = {}) =>
  makeHosts(nodeset, { rack: name, ...island, ...over });

/** r201 is well, r202 is whole in error, r203 has 4 of 32 in error and r204 one. */
const fourRacks = () => [
  ...rack('c[001-032]', 'r201'),
  ...rack('c[033-064]', 'r202', { fed: 'error' }),
  ...rack('c[065-068]', 'r203', { fed: 'error' }),
  ...rack('c[069-096]', 'r203'),
  ...rack('c097', 'r204', { fed: 'error' }),
  ...rack('c[098-128]', 'r204'),
];

const draw = (hosts: Host[], change?: (s: Snapshot) => Snapshot, props = {}) =>
  renderOn(hosts, <RackMap layer="fed" onUnit={() => {}} {...props} />, change);

const tile = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name},`) });
const face = (name: string) => tile(name).firstElementChild as HTMLElement;
const legend = () => screen.getByRole('list', { name: 'Legend of the racks' });

describe('RackMap', () => {
  it('names each line by its label, with its nodes and those out', () => {
    draw(fourRacks());
    const line = screen.getByRole('group', { name: 'Iceberg 2' });
    expect(line).toHaveTextContent('128 nodes, 37 out');
  });

  it('writes a long count with a space, and nothing out when none is', () => {
    draw(makeHosts('c[0001-1280]', island));
    expect(screen.getByRole('group', { name: 'Iceberg 2' }).textContent).toContain(
      '1\u00a0280 nodes'
    );
    expect(screen.queryByText(/out$/, { selector: 'p' })).not.toBeInTheDocument();
  });

  it('says all of a tile in its name and in its tooltip', () => {
    draw(fourRacks());
    const button = screen.getByRole('button', { name: 'r202, 32 nodes, 32 error' });
    const tips = () => screen.queryAllByRole('tooltip').map((t) => t.textContent);
    for (const [show, hide] of [
      [fireEvent.mouseEnter, fireEvent.mouseLeave],
      [fireEvent.focus, fireEvent.blur],
    ] as const) {
      expect(tips()).toEqual([]);
      show(button);
      expect(tips()).toEqual(['r202, 32 nodes32 error']);
      hide(button);
    }
    expect(tips()).toEqual([]);
  });

  it('gives each state of the tooltip its line, its mark and its color', () => {
    const hosts = rack('c[001-032]', 'r201').map((h, i) => ({
      ...h,
      fed: i < 4 ? ('error' as const) : i < 6 ? ('maintenance' as const) : h.fed,
    }));
    draw([...hosts, ...rack('c[033-064]', 'r202')]);
    const tip = (name: string) => {
      fireEvent.mouseEnter(tile(name));
      return screen.getByRole('tooltip');
    };
    const error = within(tip('r201')).getByText('4 error');
    expect(error.className).toContain('text-red-400');
    const line = error.parentElement!.parentElement!;
    expect(line.innerHTML).toContain(nodeGridStateClass({ intent: 'danger', fill: 'solid' }));
    expect(within(screen.getByRole('tooltip')).getByText('2 maintenance')).toBeInTheDocument();
    fireEvent.mouseLeave(tile('r201'));
    expect(tip('r202')).toHaveTextContent('r202, 32 nodesall OK');
  });

  it('hides the tooltip on Escape, and keeps the tile', () => {
    draw(fourRacks());
    act(() => tile('r202').focus());
    fireEvent.keyDown(tile('r202'), { key: 'Escape' });
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    expect(tile('r202')).toHaveFocus();
  });

  it('draws the mark of a whole rack, a number on amber from 10 %, else on the good color', () => {
    draw(fourRacks());
    const error = nodeGridStateClass({ intent: 'danger', fill: 'solid' });
    expect(face('r202').querySelector('[aria-hidden] > span')!.className).toContain(error);
    expect(face('r202')).toHaveTextContent('');
    expect(face('r203')).toHaveTextContent('4');
    expect(face('r203').className).toContain('bg-amber-400');
    expect(face('r204')).toHaveTextContent('1');
    expect(face('r204').className).toContain('bg-green-700');
    expect(face('r201')).toHaveTextContent('');
    expect(face('r201').className).toContain('bg-green-700');
  });

  it('draws a gray disc on a layer that waits, and says so', () => {
    renderOn(fourRacks(), <RackMap layer="sup" onUnit={() => {}} />, (s) => ({
      ...s,
      reads: { ...s.reads, supervisionSummary: { ...s.reads.supervisionSummary, asOf: null } },
    }));
    expect(tile('r201')).toHaveAccessibleName('r201, 32 nodes, no data yet');
    const disc = face('r201').querySelector('[aria-hidden] > span')!;
    expect(disc.className).toContain('rounded-full');
    expect(disc.className).toContain(nodeGridStateClass({ intent: 'neutral', fill: 'solid' }));
    expect(legend()).toHaveTextContent(/^No data yet$/);
  });

  it('keys the tiles in the words of the layer', () => {
    draw(fourRacks());
    expect(
      within(legend())
        .getAllByRole('listitem')
        .map((li) => li.textContent)
    ).toEqual([
      'Rack with no node out',
      '2nodes out',
      '510\u00a0% out or more',
      'Whole rack:',
      'Error',
      'Maintenance',
      'Unknown or old data',
    ]);
  });

  it('keeps the samples of the legend from a screen reader', () => {
    draw(fourRacks());
    for (const sample of ['2', '5']) {
      expect(within(legend()).getByText(sample).closest('[aria-hidden]')).not.toBeNull();
    }
  });

  describe('the amber', () => {
    const styled = (preset: PresetId) =>
      renderOn(
        fourRacks(),
        <ConfigContext
          value={{
            config: { ...DEFAULT_CONFIG, nodeMapStyle: { preset, states: {} } },
            warning: null,
          }}
        >
          <RackMap layer="fed" onUnit={() => {}} />
        </ConfigContext>
      );
    const sample = () => within(legend()).getByText('5');

    it('is a light gray where every state is gray, on the map and in the legend', () => {
      styled('shapes');
      for (const shown of [face('r203'), sample()]) {
        expect(shown.className).toContain('bg-gray-300');
        expect(shown.className).not.toContain('amber');
      }
      expect(face('r204').className).toContain('bg-gray-600');
    });

    it('stays amber where a state has a color', () => {
      styled('contrast');
      expect(face('r203').className).toContain('bg-amber-400');
      expect(sample().className).toContain('bg-amber-400');
    });
  });

  it('speaks of slices when there is no rack', () => {
    draw(makeHosts('c[001-064]', island));
    const list = screen.getByRole('list', { name: 'Legend of the slices' });
    expect(list).toHaveTextContent('Slice of 32 names with no node out');
    expect(list).toHaveTextContent('Whole slice of 32 names:');
  });

  describe('keyboard', () => {
    const stops = () =>
      within(screen.getByRole('group', { name: 'Iceberg 2' }))
        .getAllByRole('button')
        .map((b) => b.tabIndex);
    const press = (key: string) => fireEvent.keyDown(document.activeElement!, { key });

    it('has one stop per line, the first tile or the one left last', () => {
      draw(fourRacks());
      expect(stops()).toEqual([0, -1, -1, -1]);
      act(() => tile('r203').focus());
      act(() => tile('r203').blur());
      expect(stops()).toEqual([-1, -1, 0, -1]);
    });

    it('moves with Left and Right, and to the ends with Home and End', () => {
      draw(fourRacks());
      act(() => tile('r201').focus());
      press('ArrowRight');
      expect(tile('r202')).toHaveFocus();
      press('End');
      expect(tile('r204')).toHaveFocus();
      press('ArrowRight');
      expect(tile('r204')).toHaveFocus();
      press('ArrowLeft');
      expect(tile('r203')).toHaveFocus();
      press('Home');
      expect(tile('r201')).toHaveFocus();
    });

    it.each(['altKey', 'ctrlKey', 'metaKey'])('leaves the browser its keys with %s', (held) => {
      draw(fourRacks());
      act(() => tile('r202').focus());
      for (const key of ['ArrowLeft', 'End']) {
        expect(fireEvent.keyDown(tile('r202'), { key, [held]: true })).toBe(true);
        expect(tile('r202')).toHaveFocus();
      }
    });

    it('leaves Up and Down to the page where no row is that way', () => {
      draw(fourRacks());
      act(() => tile('r202').focus());
      for (const key of ['ArrowUp', 'ArrowDown']) {
        expect(fireEvent.keyDown(tile('r202'), { key })).toBe(true);
        expect(tile('r202')).toHaveFocus();
      }
    });

    it('goes to the tile under and over when the line wraps', () => {
      draw(fourRacks());
      // jsdom has no layout: two tiles a row, each given its place.
      ['r201', 'r202', 'r203', 'r204'].forEach((name, i) => {
        tile(name).getBoundingClientRect = () =>
          ({ top: Math.floor(i / 2) * 28, left: (i % 2) * 28 }) as DOMRect;
      });
      act(() => tile('r202').focus());
      press('ArrowDown');
      expect(tile('r204')).toHaveFocus();
      press('ArrowDown');
      expect(tile('r204')).toHaveFocus();
      press('ArrowUp');
      expect(tile('r202')).toHaveFocus();
    });
  });

  it('hands the rack of a click, with its hosts', () => {
    const onUnit = vi.fn();
    draw(fourRacks(), undefined, { onUnit });
    fireEvent.click(tile('r204'));
    expect(onUnit).toHaveBeenCalledTimes(1);
    const [unit] = onUnit.mock.calls[0]!;
    expect([unit.kind, unit.name, unit.hosts.length]).toEqual(['rack', 'r204', 32]);
  });

  it('presses the tile whose every host is picked', () => {
    const hosts = fourRacks();
    const picked = new Set([...hosts.slice(0, 32), ...hosts.slice(32, 40)].map((h) => h.name));
    draw(hosts, undefined, { picked });
    expect(tile('r201')).toHaveAttribute('aria-pressed', 'true');
    expect(tile('r202')).toHaveAttribute('aria-pressed', 'false');
  });

  it('outlines the pressed tile where forced colors drop its ring', () => {
    draw(fourRacks(), undefined, { picked: new Set<string>() });
    expect(tile('r201').className).toContain('forced-colors:aria-pressed:outline-solid');
  });

  it('presses nothing where nothing is picked from', () => {
    draw(fourRacks());
    expect(tile('r201')).not.toHaveAttribute('aria-pressed');
  });

  it('keeps one mark a host under the lines, with their legend', () => {
    draw([...fourRacks(), ...makeHosts('mg[1-2]', { group: 'fn_management', slurm: null })]);
    expect(screen.getByRole('button', { name: 'mg1, OK' })).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Legend' })).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'fn_management' })).not.toBeInTheDocument();
  });

  it('draws 40 tiles to a line in a wide window', () => {
    const grid = () => tile('r201').closest('[data-tiles]')!.className.split(' ');
    draw(fourRacks());
    expect(grid()).toContain('grid-cols-40');
  });

  it('fits as many tiles as it can in a boxed app, up to the width of a card alone', () => {
    const boxed = {
      preferences: DEFAULT_PREFERENCES,
      setPreference: () => {},
      appearance: { ...DEFAULT_APPEARANCE, container: 'boxed' as const },
      setAppearance: () => {},
    };
    renderOn(
      fourRacks(),
      <PreferencesContext value={boxed}>
        <RackMap layer="fed" onUnit={() => {}} />
      </PreferencesContext>
    );
    const grid = tile('r201').closest('[data-tiles]')!.className.split(' ');
    expect(grid).not.toContain('grid-cols-40');
    expect(grid).toContain('max-sm:grid-cols-12');
  });

  describe('on a tick', () => {
    it('draws no tile again when no state changes', () => {
      const { tick } = draw(fourRacks());
      vi.mocked(TileFace).mockClear();
      act(() => tick());
      expect(tilesDrawn()).toBe(0);
    });

    it('draws again the tile that changed alone', () => {
      const { tick } = draw(fourRacks());
      vi.mocked(TileFace).mockClear();
      act(() =>
        tick((s) => ({
          ...s,
          hosts: s.hosts.map((h) => (h.name === 'c001' ? { ...h, fed: 'error' as const } : h)),
        }))
      );
      expect(tilesDrawn()).toBe(1);
      expect(tile('r201')).toHaveAccessibleName('r201, 32 nodes, 1 error');
    });
  });
});
