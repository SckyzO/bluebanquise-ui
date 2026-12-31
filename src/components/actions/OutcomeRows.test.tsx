import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OutcomeRows } from './OutcomeRows';

type Notify = (entries: Partial<IntersectionObserverEntry>[]) => void;

// jsdom lays nothing out: the test says which blocks come near the view, and how high they are.
let notify: Notify;
let options: IntersectionObserverInit | undefined;

beforeEach(() => {
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(callback: Notify, init?: IntersectionObserverInit) {
        notify = callback;
        options = init;
      }
      observe() {}
      disconnect() {}
    }
  );
});
afterEach(() => vi.unstubAllGlobals());

const names = (n: number) => Array.from({ length: n }, (_, i) => `c${i + 1}`);

/** The list in a box that scrolls; `failed` have a Retry. */
function mount(count: number, failed: readonly string[] = []) {
  const { container } = render(
    <div data-testid="scroller" style={{ overflowY: 'auto' }}>
      <OutcomeRows
        rows={names(count)}
        itemOf={(host) => ({
          id: host,
          name: host,
          status: 'done',
          action: failed.includes(host) ? <button type="button">Retry {host}</button> : undefined,
        })}
        hasButton={(host) => failed.includes(host)}
      />
    </div>
  );
  const blocks = () => [...container.querySelectorAll<HTMLElement>('[data-block]')];
  /** The numbers of the blocks whose rows are drawn. */
  const drawn = () => blocks().flatMap((b, i) => (b.querySelector('li') === null ? [] : [i]));
  const move = (moves: { block: number; near: boolean; height?: number }[]) =>
    act(() =>
      notify(
        moves.map(({ block, near, height = 0 }) => ({
          target: blocks()[block]!,
          isIntersecting: near,
          boundingClientRect: { height } as DOMRectReadOnly,
        }))
      )
    );
  return { blocks, drawn, move };
}

const lists = () => screen.getAllByRole('list').map((list) => list.getAttribute('aria-label'));

describe('OutcomeRows', () => {
  it('up to 500 rows, one list with all of them', () => {
    mount(500);
    expect(lists()).toEqual(['Nodes']);
    expect(screen.getAllByRole('listitem')).toHaveLength(500);
  });

  it('past 500, only the rows near the view', () => {
    const { blocks, drawn, move } = mount(9_963);
    expect(blocks()).toHaveLength(200);
    expect(drawn()).toEqual([0]);
    move([
      { block: 0, near: false },
      { block: 99, near: true },
      { block: 100, near: true },
    ]);
    expect(drawn()).toEqual([99, 100]);
    expect(screen.getAllByRole('listitem')).toHaveLength(100);
    expect(screen.getByText('c4951')).toBeInTheDocument();
  });

  it('every row is in a block, once and in order', () => {
    const { blocks, move } = mount(1_020);
    move(blocks().map((_, block) => ({ block, near: true })));
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(
      names(1_020).map((host) => expect.stringMatching(new RegExp(`^${host}Done`)))
    );
  });

  it('looks at the box that scrolls, from before a block is in view', () => {
    mount(501);
    expect(options?.root).toBe(screen.getByTestId('scroller'));
    expect(options?.rootMargin).toBe('100% 0px');
  });

  it('says which rows each block holds and how many there are, drawn or not', () => {
    const { blocks } = mount(9_963);
    expect(lists()).toEqual(['Nodes 1 to 50 of 9963']);
    expect(blocks()[1]).toHaveTextContent(/^Nodes 51 to 100 of 9963$/);
    expect(blocks()[199]).toHaveTextContent(/^Nodes 9951 to 9963 of 9963$/);
  });

  it('a block that leaves keeps its height; one not drawn yet takes the height of the first', () => {
    const { blocks, move } = mount(520);
    move([{ block: 0, near: true, height: 2_000 }]);
    expect(blocks()[0]!.style.height).toBe('');
    expect(blocks()[4]!.style.height).toBe('2000px');
    // 20 rows in the last one.
    expect(blocks()[10]!.style.height).toBe('800px');
    move([{ block: 3, near: true, height: 2_000 }]);
    expect(blocks()[3]!.style.height).toBe('');
    // Its rows wrap: higher than expected.
    move([{ block: 3, near: false, height: 2_600 }]);
    expect(blocks()[3]!.style.height).toBe('2600px');
    expect(blocks()[4]!.style.height).toBe('2000px');
  });

  it('draws the block of the buttons before and after, so that Tab goes from one to the next', () => {
    // In blocks 1, 5, 9 and 11.
    const { drawn, move } = mount(600, ['c60', 'c270', 'c480', 'c590']);
    // From the header and the footer, Tab enters by the first and the last.
    expect(drawn()).toEqual([0, 1, 11]);
    fireEvent.focus(screen.getByRole('button', { name: 'Retry c60' }));
    expect(drawn()).toEqual([0, 1, 5, 11]);
    fireEvent.focus(screen.getByRole('button', { name: 'Retry c270' }));
    expect(drawn()).toEqual([0, 1, 5, 9, 11]);
    // Scrolled, not focused: the next Tab starts there.
    move([
      { block: 0, near: false },
      { block: 7, near: true },
    ]);
    expect(drawn()).toEqual([1, 5, 7, 9, 11]);
  });

  it('keeps the block that has the focus as it goes out of view', () => {
    // In blocks 1, 5, 9 and 11. Near 11, only the focus keeps 5: Tab needs 1, 9 and 11.
    const { drawn, move } = mount(600, ['c60', 'c270', 'c480', 'c590']);
    act(() => screen.getByRole('button', { name: 'Retry c60' }).focus());
    const retry = screen.getByRole('button', { name: 'Retry c270' });
    act(() => retry.focus());
    move([
      { block: 0, near: false },
      { block: 11, near: true },
    ]);
    expect(drawn()).toEqual([1, 5, 9, 11]);
    expect(retry).toHaveFocus();
  });
});
