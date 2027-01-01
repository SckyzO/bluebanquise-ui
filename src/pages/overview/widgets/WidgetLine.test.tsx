import { act, render, screen } from '@testing-library/react';
import { useEffect } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { WidgetId } from '../../../components/widgetLines';
import { setWindowWidth } from '../../../test-window';
import { makeSnapshot } from '../../operations/fixtures/ops';
import { fakeSource, nowWrapper } from '../../operations/fixtures/source';
import { WidgetLine } from './WidgetLine';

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
    WIDGETS: {
      ...{ large: widget('large'), a: widget('a'), b: widget('b'), c: widget('c') },
      d: widget('d', (site) => site.canRead),
    },
  };
});

const draw = (ids: string[], role: 'operator' | 'viewer' = 'operator') =>
  render(<WidgetLine ids={ids as WidgetId[]} />, {
    wrapper: nowWrapper(fakeSource(makeSnapshot()).source, role),
  });
const bodies = () => screen.queryAllByText(/./).map((p) => p.textContent);
/** The shares of its columns: "3 2". */
const columns = (container: HTMLElement) =>
  [...(container.firstElementChild as HTMLElement).style.gridTemplateColumns.matchAll(/(\d+)fr/g)]
    .map(([, share]) => share)
    .join(' ');

beforeEach(() => mounted.mockClear());

describe('WidgetLine', () => {
  it.each([
    [2560, ['a', 'b', 'c', 'd'], ['a beside', 'b beside', 'c beside', 'd beside'], '1 1 1 1'],
    [1440, ['a', 'b', 'c', 'd'], ['a beside', 'b beside', 'c beside', 'd beside'], '1 1'],
    [1000, ['a', 'b', 'c', 'd'], ['a', 'b', 'c', 'd'], '1'],
    [390, ['a', 'b', 'c', 'd'], ['a', 'b', 'c', 'd'], '1'],
    [1880, ['large', 'a'], ['large beside', 'a beside'], '3 2'],
    [1879, ['large', 'a'], ['large', 'a'], '1'],
    [1400, ['a', 'b', 'c'], ['a beside', 'b beside', 'c'], '1 1'],
    [1399, ['a', 'b'], ['a', 'b'], '1'],
    [2560, ['large'], ['large'], '1'],
  ])('at %i px, puts %j in order, with who shares a row', (px, ids, drawn, shares) => {
    setWindowWidth(px);
    const { container } = draw(ids);
    expect(bodies()).toEqual(drawn);
    expect(columns(container)).toBe(shares);
    // One that is alone takes every column, whatever the other rows of its line share.
    expect(
      [...container.firstElementChild!.children].map((cell) =>
        cell.classList.contains('col-span-full')
      )
    ).toEqual(drawn.map((text) => !text.endsWith(' beside')));
  });

  it('leaves the room of a widget that the role does not have to the others', () => {
    setWindowWidth(2560);
    const { container } = draw(['a', 'd'], 'viewer');
    expect(bodies()).toEqual(['a']);
    expect(columns(container)).toBe('1');
    expect(mounted).toHaveBeenCalledExactlyOnceWith('a');
  });

  it('draws no line when none of its widgets is there', () => {
    expect(draw(['d'], 'viewer').container).toBeEmptyDOMElement();
  });

  it('mounts no widget that is on no line, nor one again when the window changes', () => {
    setWindowWidth(2560);
    draw(['large', 'a']);
    act(() => setWindowWidth(1440));
    act(() => setWindowWidth(390));
    expect(bodies()).toEqual(['large', 'a']);
    expect(mounted.mock.calls).toEqual([['large'], ['a']]);
  });
});
