// The rows of an action's result. Cosmos's OutcomeList draws every row it is given, and 10,000 of
// them hold the page: past `ALL_DRAWN`, only the ones near the view are drawn.
import { OutcomeList, type OutcomeListItem } from '@sckyzo/cosmos-react';
import { useEffect, useRef, useState } from 'react';

/** Up to here one list has every row, which the browser's own search finds too. */
const ALL_DRAWN = 500;
const BLOCK = 50;
/**
 * How far out of the view a block is drawn already: the height of the box, more than Page Down goes.
 * As a block above the view is drawn, Chrome and Firefox hold the rows they show. Safari does not:
 * they move there when that block is not as high as expected.
 */
const AHEAD = '100%';
/** The height of a row until the first block is measured. */
const ROW_PX = 33;

interface Props<T> {
  rows: readonly T[];
  itemOf(row: T): OutcomeListItem;
  /** Whether the row has a button, which Tab must reach. */
  hasButton(row: T): boolean;
}

export function OutcomeRows<T>(props: Props<T>) {
  const { rows, itemOf } = props;
  if (rows.length > ALL_DRAWN) return <Blocks {...props} />;
  return <OutcomeList aria-label="Nodes" items={rows.map(itemOf)} />;
}

/** The box that scrolls around `el`; the window when there is none. */
function scrollerOf(el: HTMLElement): HTMLElement | null {
  let box = el.parentElement;
  while (box !== null && !/auto|scroll/.test(getComputedStyle(box).overflowY)) {
    box = box.parentElement;
  }
  return box;
}

/**
 * The blocks to draw: the ones near the view and the one that has the focus; then, for Tab to go
 * from one button to the next, the block of the button before and after each of these, and of the
 * first and the last, where Tab enters the list.
 */
function toDraw(
  near: ReadonlySet<number>,
  focused: number | null,
  withButton: readonly number[]
): ReadonlySet<number> {
  const drawn = new Set(near);
  if (focused !== null) drawn.add(focused);
  if (withButton.length === 0) return drawn;
  const from = [Math.min(...near), Math.max(...near), ...(focused === null ? [] : [focused])];
  for (const at of from) {
    const before = withButton.filter((block) => block < at).at(-1);
    const after = withButton.find((block) => block > at);
    if (before !== undefined) drawn.add(before);
    if (after !== undefined) drawn.add(after);
  }
  return drawn.add(withButton[0]!).add(withButton.at(-1)!);
}

/**
 * The rows in blocks of `BLOCK`, a list each. A block out of the view keeps its place, as high as it
 * was or as the first one is, and its name, "Nodes 51 to 100 of 9963": a screen reader reads where
 * it is, and the rows come as it gets there.
 */
function Blocks<T>({ rows, itemOf, hasButton }: Props<T>) {
  const box = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState<ReadonlySet<number>>(() => new Set([0]));
  const [focused, setFocused] = useState<number | null>(null);
  // The height of each block once drawn, as last seen.
  const [heights, setHeights] = useState<ReadonlyMap<number, number>>(() => new Map());
  const blocks = Array.from({ length: Math.ceil(rows.length / BLOCK) }, (_, i) =>
    rows.slice(i * BLOCK, (i + 1) * BLOCK)
  );
  const count = blocks.length;

  useEffect(() => {
    const el = box.current!;
    const at = (block: Element) => Number((block as HTMLElement).dataset.block);
    const observer = new IntersectionObserver(
      (entries) => {
        setNear((now) => {
          const next = new Set(now);
          for (const { target, isIntersecting } of entries) {
            if (isIntersecting) next.add(at(target));
            else next.delete(at(target));
          }
          return next;
        });
        const seen = entries
          .filter(({ target }) => target.querySelector('li') !== null)
          .map(
            ({ target, boundingClientRect }) => [at(target), boundingClientRect.height] as const
          );
        if (seen.length > 0) setHeights((now) => new Map([...now, ...seen]));
      },
      { root: scrollerOf(el), rootMargin: `${AHEAD} 0px` }
    );
    for (const block of el.children) observer.observe(block);
    return () => observer.disconnect();
  }, [count]);

  const withButton = blocks.flatMap((block, i) => (block.some(hasButton) ? [i] : []));
  const drawn = toDraw(near, focused, withButton);
  const rowHeight = (heights.get(0) ?? BLOCK * ROW_PX) / BLOCK;

  return (
    <div ref={box}>
      {blocks.map((block, i) => {
        const name = `Nodes ${i * BLOCK + 1} to ${i * BLOCK + block.length} of ${rows.length}`;
        return (
          <div
            key={i}
            data-block={i}
            className="relative border-(--color-border) not-last:border-b"
            style={
              drawn.has(i) ? undefined : { height: heights.get(i) ?? rowHeight * block.length }
            }
            onFocus={() => setFocused(i)}
          >
            {drawn.has(i) ? (
              <OutcomeList aria-label={name} items={block.map(itemOf)} />
            ) : (
              <span className="sr-only">{name}</span>
            )}
          </div>
        );
      })}
    </div>
  );
}
