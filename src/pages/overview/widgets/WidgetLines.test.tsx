import { act, render, screen } from '@testing-library/react';
import { useEffect } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { WidgetLines as Lines } from '../../../components/widgetLines';
import { setWindowWidth } from '../../../test-window';
import { makeSnapshot } from '../../operations/fixtures/ops';
import { fakeSource, nowWrapper } from '../../operations/fixtures/source';
import { WidgetLines } from './WidgetLines';

const mounted = vi.hoisted(() => vi.fn<(id: string) => void>());

// Stand-ins, since the page has two widgets: a large one and four small ones, `d` for operators.
vi.mock('../../../components/widgetLines', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../components/widgetLines')>()),
  WIDGET_INFO: {
    large: { places: 2 },
    ...{ a: { places: 1 }, b: { places: 1 }, c: { places: 1 }, d: { places: 1 } },
  },
}));
vi.mock('./registry', () => {
  const widget = (id: string, isOffered: (site: { canRead: boolean }) => boolean = () => true) => {
    function Body({ isBeside }: { isBeside: boolean }) {
      useEffect(() => mounted(id), []);
      return <p>{`${id}${isBeside ? ' beside' : ''}`}</p>;
    }
    return { isOffered, Body };
  };
  return {
    placeOf: (id: string) => id,
    WIDGETS: {
      ...{ large: widget('large'), a: widget('a'), b: widget('b'), c: widget('c') },
      d: widget('d', (site) => site.canRead),
    },
  };
});

const page = (lines: string[][]) => <WidgetLines lines={lines as unknown as Lines} />;
const draw = (lines: string[][], role: 'operator' | 'viewer' = 'operator') =>
  render(page(lines), { wrapper: nowWrapper(fakeSource(makeSnapshot()).source, role) });
const bodies = () => screen.queryAllByText(/./).map((p) => p.textContent);
/** The share of its row that each one has, in percent. */
const shares = (container: HTMLElement) =>
  [...container.firstElementChild!.children].map((cell) =>
    Math.round(parseFloat(/[\d.]+%/.exec((cell as HTMLElement).style.flexBasis)![0]))
  );

beforeEach(() => mounted.mockClear());

describe('WidgetLines', () => {
  it.each([
    [2560, 'a b c d', ['a beside', 'b beside', 'c beside', 'd beside'], [25, 25, 25, 25]],
    [1440, 'a b c d', ['a beside', 'b beside', 'c beside', 'd beside'], [50, 50, 50, 50]],
    [1000, 'a b c d', ['a', 'b', 'c', 'd'], [100, 100, 100, 100]],
    [390, 'a b c d', ['a', 'b', 'c', 'd'], [100, 100, 100, 100]],
    [1880, 'large a', ['large beside', 'a beside'], [60, 40]],
    [1879, 'large a', ['large', 'a'], [100, 100]],
    [1400, 'a b c', ['a beside', 'b beside', 'c'], [50, 50, 100]],
    [1399, 'a b', ['a', 'b'], [100, 100]],
    [2560, 'large', ['large'], [100]],
    [2560, 'a | large b', ['a', 'large beside', 'b beside'], [100, 60, 40]],
    // The room that a line leaves is not for the next one.
    [1440, 'a | b', ['a', 'b'], [100, 100]],
  ])('at %i px, puts %j in order, with who shares a row', (px, text, drawn, widths) => {
    setWindowWidth(px);
    const { container } = draw(text.split(' | ').map((line) => line.split(' ')));
    expect(bodies()).toEqual(drawn);
    expect(shares(container)).toEqual(widths);
  });

  it('leaves the room of a widget that the role does not have to the others', () => {
    setWindowWidth(2560);
    const { container } = draw([['a', 'd']], 'viewer');
    expect(bodies()).toEqual(['a']);
    expect(shares(container)).toEqual([100]);
    expect(mounted).toHaveBeenCalledExactlyOnceWith('a');
  });

  it('draws nothing when none of its widgets is there', () => {
    expect(draw([['d']], 'viewer').container).toBeEmptyDOMElement();
  });

  it('mounts no widget that is on no line, nor one again when the window or the lines change', () => {
    setWindowWidth(2560);
    const { rerender } = draw([['large', 'a']]);
    act(() => setWindowWidth(1440));
    act(() => setWindowWidth(390));
    expect(bodies()).toEqual(['large', 'a']);
    rerender(page([['a'], ['large']]));
    expect(bodies()).toEqual(['a', 'large']);
    rerender(page([['b', 'large'], ['a']]));
    expect(bodies()).toEqual(['b', 'large', 'a']);
    expect(mounted.mock.calls).toEqual([['large'], ['a'], ['b']]);
  });
});
