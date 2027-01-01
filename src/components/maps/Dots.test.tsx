import { act, fireEvent, screen, within } from '@testing-library/react';
import { useLayoutEffect, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_APPEARANCE } from '../../app/appearance';
import { DEFAULT_PREFERENCES } from '../../app/preferences';
import { PreferencesContext } from '../../app/preferencesContext';
import type { Host } from '../../data/model';
import { makeHosts } from '../../pages/operations/fixtures/ops';
import type { Layer } from '../mapLayers';
import { presetLook } from '../nodeMapStyle';
import { Dots } from './Dots';
import { renderOn } from './fixtures/render';

// jsdom draws nothing and lays nothing out: the canvas keeps its rectangles, the map has a width
// the test gives, and each mark of the legend the color of its class.
type Rect = [color: string, x: number, y: number, w: number, h: number];
const drawn = new Map<HTMLCanvasElement, Rect[]>();
let width = 0;
let resize: () => void = () => {};

const CSS = `
  .bg-green-600 { background-color: rgb(0, 200, 0); }
  [class~='bg-[var(--node-grid-danger,var(--color-red-500))]'] { background-color: rgb(200, 0, 0); }
  [class~='bg-[var(--node-grid-info,var(--color-blue-500))]'] { background-color: rgb(0, 0, 200); }
  .bg-gray-500 { background-color: rgb(90, 90, 90); }
  .bg-category-orange { background-color: rgb(200, 100, 0); }
  .dark .bg-green-600 { background-color: rgb(0, 100, 0); }
`;
const GREEN = 'rgb(0, 200, 0)';
const RED = 'rgb(200, 0, 0)';

let sheet: HTMLStyleElement;

beforeEach(() => {
  drawn.clear();
  width = 63;
  sheet = document.createElement('style');
  sheet.textContent = CSS;
  document.head.append(sheet);
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => width);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
    this: HTMLCanvasElement
  ) {
    const rects: Rect[] = [];
    drawn.set(this, rects);
    const context = {
      fillStyle: '',
      fillRect: (x: number, y: number, w: number, h: number) =>
        rects.push([context.fillStyle, x, y, w, h]),
    };
    return context as unknown as CanvasRenderingContext2D;
  } as unknown as HTMLCanvasElement['getContext']);
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        resize = callback;
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
});

afterEach(() => {
  sheet.remove();
  document.documentElement.classList.remove('dark');
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const island = { island: 'Iceberg 2' };
const rack = (nodeset: string, name: string, over: Partial<Host> = {}) =>
  makeHosts(nodeset, { rack: name, ...island, ...over });

/** Four racks of 8, the second in error; a node in maintenance; a group that keeps marks. */
const hosts = () => [
  ...rack('c[01-08]', 'r201'),
  ...rack('c[09-16]', 'r202', { fed: 'error' }),
  ...rack('c[17-24]', 'r203'),
  ...rack('c[25-31]', 'r204'),
  ...rack('c32', 'r204', { fed: 'maintenance' }),
  ...makeHosts('st[1-3]', { group: 'fn_storage', slurm: null }),
];

const picture = () => screen.getByRole('img', { name: /^\d+ hosts?, / });
const canvas = () => picture().querySelector('canvas')!;
const rects = () => drawn.get(canvas())!;

// The canvas is at the corner of the window in jsdom: its places are those of the pointer.
const point = (
  type: 'pointermove' | 'pointerout' | 'click',
  x: number,
  y: number,
  pointerType = 'mouse'
) => {
  const event = new MouseEvent(type, { bubbles: true, clientX: x, clientY: y });
  Object.defineProperty(event, 'pointerType', { value: pointerType });
  fireEvent(canvas(), event);
};

const show = (layer: Layer = 'fed', onUnit = vi.fn(), change?: Parameters<typeof renderOn>[2]) => ({
  onUnit,
  ...renderOn(hosts(), <Dots layer={layer} onUnit={onUnit} />, change),
});

describe('Dots', () => {
  it('is one picture that counts its hosts, over the marks of the groups out of Slurm', () => {
    show();
    expect(picture()).toHaveAccessibleName('32 hosts, 8 out');
    expect(picture()).toHaveTextContent('Iceberg 2');
    expect(picture()).toHaveTextContent('32 nodes, 8 out');
    expect(screen.getByRole('button', { name: /^st1, / })).toBeInTheDocument();
  });

  it('has its height for a neighbour that measures the page before it is painted', () => {
    const heights: string[] = [];
    /** Drawn twice, as the map is once it knows its width; its effect comes before the map's. */
    function Neighbour() {
      const [turn, setTurn] = useState(0);
      useLayoutEffect(() => {
        const measure = () => {
          heights.push(canvas().style.height);
          if (turn === 0) setTurn(1);
        };
        measure();
      }, [turn]);
      return null;
    }
    renderOn(
      hosts(),
      <>
        <Neighbour />
        <Dots layer="fed" onUnit={vi.fn()} />
      </>
    );
    expect(canvas().style.height).not.toBe('');
    expect(heights.at(-1)).toBe(canvas().style.height);
  });

  it('counts each state in words above it', () => {
    show();
    const states = within(screen.getByRole('list', { name: 'Nodes by state' }));
    expect(states.getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'OK 23',
      'Error 8',
      'Maintenance 1',
      'Unknown or old data 0',
    ]);
  });

  it('names each whole rack, a button that hands it over', () => {
    const { onUnit } = show();
    fireEvent.click(screen.getByRole('button', { name: 'rack r202, whole, error' }));
    expect(onUnit.mock.calls[0]![0]).toMatchObject({ kind: 'rack', name: 'r202' });
  });

  it('gives the other ways to a node under it', () => {
    show();
    expect(
      screen.getByText(/^Each node is also in Racks, on the button above, and on the/)
    ).toHaveTextContent('Each node is also in Racks, on the button above, and on the Hosts page.');
    expect(screen.getByRole('link', { name: 'Hosts page' })).toHaveAttribute('href', '/hosts');
  });

  it('draws the racks as blocks of 4 dots across, as many on a line as fit', () => {
    show();
    // Three blocks of 19 px and two gaps of 2 px take 61 of the 63 px.
    expect(rects()).toHaveLength(32);
    expect(rects()[0]).toEqual([GREEN, 0, 0, 4, 4]);
    expect(rects()[3]).toEqual([GREEN, 15, 0, 4, 4]);
    expect(rects()[4]).toEqual([GREEN, 0, 5, 4, 4]);
    expect(rects()[8]).toEqual([RED, 21, 0, 4, 4]);
    expect(rects()[16]).toEqual([GREEN, 42, 0, 4, 4]);
    // The fourth rack goes on, under the two rows of the first three.
    expect(rects()[24]).toEqual([GREEN, 0, 13, 4, 4]);
    expect(rects()[31]).toEqual(['rgb(0, 0, 200)', 15, 18, 4, 4]);
  });

  it('takes the width of its card, when that changes too', () => {
    show();
    width = 84;
    act(() => resize());
    expect(rects()[24]).toEqual([GREEN, 63, 0, 4, 4]);
  });

  it('draws on whole pixels of the screen at a zoom of 150 %, and finds the same node', () => {
    vi.stubGlobal('devicePixelRatio', 1.5);
    const { onUnit } = show();
    for (const [, ...box] of rects()) expect(box.every(Number.isInteger)).toBe(true);
    expect(rects()[1]).toEqual([GREEN, 8, 0, 6, 6]);
    // One pixel of the canvas for one of the screen.
    expect(parseFloat(canvas().style.width) * 1.5).toBeCloseTo(canvas().width);
    expect(parseFloat(canvas().style.height) * 1.5).toBeCloseTo(canvas().height);
    point('click', 22, 2);
    expect(onUnit.mock.calls[0]![0]).toMatchObject({ name: 'r202' });
  });

  it('draws again when the page is zoomed', () => {
    vi.stubGlobal('devicePixelRatio', 1);
    const zoomed = new Set<() => void>();
    vi.stubGlobal('matchMedia', () => ({
      matches: false,
      addEventListener: (_type: string, listener: () => void) => zoomed.add(listener),
      removeEventListener: (_type: string, listener: () => void) => zoomed.delete(listener),
    }));
    show();
    const zoom = (ratio: number) =>
      act(() => {
        vi.stubGlobal('devicePixelRatio', ratio);
        for (const tell of [...zoomed]) tell();
      });
    expect(canvas().width).toBe(63);
    zoom(1.5);
    expect(canvas().width).toBe(95);
    expect(rects()[1]).toEqual([GREEN, 8, 0, 6, 6]);
    zoom(2);
    expect(canvas().width).toBe(126);
    expect(rects()[1]).toEqual([GREEN, 10, 0, 8, 8]);
  });

  it('draws again in the colors of a theme changed meanwhile', async () => {
    show();
    act(() => document.documentElement.classList.add('dark'));
    await vi.waitFor(() => expect(rects()[0]![0]).toBe('rgb(0, 100, 0)'));
  });

  it('names the node under the pointer with its state, and nothing between the racks', () => {
    show();
    point('pointermove', 22, 2);
    expect(screen.getByRole('tooltip')).toHaveTextContent('c09, Error');
    point('pointermove', 16, 19);
    expect(screen.getByRole('tooltip')).toHaveTextContent('c32, Maintenance');
    point('pointermove', 30, 19);
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    point('pointermove', 22, 2);
    // React reads a pointer that leaves from the one that goes out.
    point('pointerout', 22, 2);
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('draws a node again when its state changes, and forgets one that left under the pointer', () => {
    const { tick } = show();
    point('pointermove', 1, 14);
    expect(screen.getByRole('tooltip')).toHaveTextContent('c25, OK');
    const [first, ...others] = hosts().filter((h) => h.rack !== 'r204');
    act(() => tick((s) => ({ ...s, hosts: [{ ...first!, fed: 'error' }, ...others] })));
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    expect(rects()).toHaveLength(24);
    expect(rects()[0]![0]).toBe(RED);
    expect(rects()[1]![0]).toBe(GREEN);
  });

  it('hands over the rack of the dot clicked, and nothing outside of them', () => {
    const { onUnit } = show();
    point('click', 30, 19);
    expect(onUnit).not.toHaveBeenCalled();
    point('click', 22, 2);
    expect(onUnit.mock.calls[0]![0]).toMatchObject({ kind: 'rack', name: 'r202' });
  });

  it('opens the rack at a tap, with no tooltip left behind', () => {
    const { onUnit } = show();
    point('pointermove', 22, 2, 'touch');
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    point('click', 22, 2, 'touch');
    expect(onUnit).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('counts a node that Slurm drains and hears nothing from as down, as the racks do', () => {
    renderOn(
      rack('c[01-08]', 'r201', { slurm: 'drain', notResponding: true }),
      <Dots layer="slurm" onUnit={() => {}} />
    );
    point('pointermove', 1, 1);
    expect(screen.getByRole('tooltip')).toHaveTextContent('c01, Down');
    expect(rects()[0]![0]).toBe(RED);
  });

  it('presses the whole racks whose nodes are all picked', () => {
    const picked = new Set(makeHosts('c[09-16]').map((h) => h.name));
    renderOn(hosts(), <Dots layer="fed" picked={picked} onUnit={() => {}} />);
    expect(screen.getByRole('button', { name: 'rack r202, whole, error' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
  });

  it('says that a layer waits, and gives no state', () => {
    show('sup', vi.fn(), (s) => ({
      ...s,
      reads: { ...s.reads, supervisionSummary: { ...s.reads.supervisionSummary, asOf: null } },
    }));
    expect(picture()).toHaveAccessibleName('32 hosts, no data yet');
    expect(screen.getByRole('list', { name: 'Nodes by state' })).toHaveTextContent(/^No data yet$/);
    expect(new Set(rects().map(([color]) => color))).toEqual(new Set(['rgb(90, 90, 90)']));
    point('pointermove', 1, 1);
    expect(screen.getByRole('tooltip')).toHaveTextContent('c01, No data yet');
  });
});

describe('the colors of the dots', () => {
  const NOTE =
    'The colors here are those of Colorblind-safe: in your style, two states would have the same one.';

  it('are those of the style, with nothing to say', () => {
    show();
    expect(screen.queryByText(NOTE)).not.toBeInTheDocument();
  });

  it('are those of Colorblind-safe where the style has one color for two states', () => {
    renderOn(
      hosts(),
      <PreferencesContext
        value={{
          preferences: {
            ...DEFAULT_PREFERENCES,
            nodeMapStyle: { preset: 'shapes', states: {} },
          },
          setPreference: () => {},
          appearance: DEFAULT_APPEARANCE,
          setAppearance: () => {},
        }}
      >
        <Dots layer="fed" onUnit={() => {}} />
      </PreferencesContext>
    );
    expect(screen.getByText(NOTE)).toBeInTheDocument();
    expect(presetLook('colorblind', 'fed', 'error').intent).toBe('orange');
    expect(rects()[8]![0]).toBe('rgb(200, 100, 0)');
    expect(rects()[0]![0]).toBe('rgb(0, 0, 200)');
  });
});
