// How many rows "What needs someone" has when it follows the window: the most, from 5 to 10, with
// which the page fits in it.
import { useEffect, useLayoutEffect, useState, useSyncExternalStore, type RefObject } from 'react';
import { holds } from '../../data/normalize/parts';
import type { ReadState, Snapshot } from '../../data/model';

/** Under these, the list says too little. */
const LEAST = 5;

/**
 * The number of rows, from how far the page goes past the window with each: `past[0]` with `most`
 * rows, then with one fewer each time. The first that fits. When none does, the most rows of the
 * least height: fewer win nothing once the map beside the list is the higher of the two.
 */
export function fittingRows(past: readonly number[], most: number): number {
  const fits = past.findIndex((px) => px <= 0);
  return most - (fits === -1 ? past.indexOf(Math.min(...past)) : fits);
}

const isAwaited = ({ asOf, failure }: ReadState) => asOf === null && !holds(failure);

/**
 * Whether all that sets the heights of the page has answered once, or will not soon: the host list,
 * the alerts, the store and the packs, with the hosts of two of them.
 */
export function hasFirstData({ reads }: Pick<Snapshot, 'reads'>): boolean {
  if ([reads.inventory, reads.alerts, reads.board].some(isAwaited)) return false;
  return (['supervision', 'operation', 'slurm'] as const).every((pack) => {
    const summary = reads[`${pack}Summary`];
    if (isAwaited(summary)) return false;
    // The list of hosts is asked for once the summary has answered.
    return pack === 'operation' || summary.asOf === null || !isAwaited(reads[`${pack}Hosts`]);
  });
}

/** What scrolls around an element. */
function scrollerOf(element: Element): Element | null {
  let at = element.parentElement;
  while (at !== null && !/auto|scroll/.test(getComputedStyle(at).overflowY)) at = at.parentElement;
  return at;
}

/** How far the page goes past the window, in px, or the list alone when the page is one column. */
function pastWindow(list: Element, page: Element, isSplit: boolean): number {
  if (isSplit) return page.scrollHeight - page.clientHeight;
  const top = page.getBoundingClientRect().top + page.clientTop - page.scrollTop;
  return Math.round(list.getBoundingClientRect().bottom - top) - page.clientHeight;
}

const windowSize = () => `${window.innerWidth}x${window.innerHeight}`;
function onResize(listener: () => void) {
  window.addEventListener('resize', listener);
  return () => window.removeEventListener('resize', listener);
}

/**
 * The most rows that the list may have, `most` at most. It is settled before the page is painted:
 * the list is drawn with each number in turn, from the most, and measured. Then again when the
 * window or `settledFor` changes, and never because a row came or went. Until the fonts are there,
 * a row is a little lower: they settle it again too, the first time the page opens.
 *
 * @param isOn Whether the number follows the window: `most` otherwise.
 * @param inList An element of the list's card.
 */
export function useFittingRows({
  isOn,
  most,
  isSplit,
  settledFor,
  inList,
}: {
  isOn: boolean;
  most: number;
  /** Whether the map is beside the list: the whole page can then fit. */
  isSplit: boolean;
  settledFor: string;
  inList: RefObject<Element | null>;
}): number {
  const size = useSyncExternalStore(onResize, windowSize);
  const [hasFonts, setHasFonts] = useState(false);
  const key = [isOn, most, isSplit, size, hasFonts, settledFor].join(' ');
  const start = { key, rows: most, past: [] as number[], isSettled: !isOn };
  const [held, setHeld] = useState(start);
  let now = held;
  if (held.key !== key) {
    now = start;
    setHeld(start);
  }
  const { rows, past, isSettled } = now;

  useLayoutEffect(() => {
    if (isSettled) return;
    const measure = () => {
      const list = inList.current?.closest('section');
      const page = list && scrollerOf(list);
      if (!page) return;
      const all = [...past, pastWindow(list, page, isSplit)];
      const isLast = all.at(-1)! <= 0 || rows === LEAST;
      const next = isLast ? fittingRows(all, most) : rows - 1;
      setHeld({ key, rows: next, past: all, isSettled: isLast });
    };
    measure();
  }, [isSettled, key, rows, past, most, isSplit, inList]);

  // After the first measure, which is what asks for them. jsdom has no fonts.
  useEffect(() => {
    if (!('fonts' in document) || document.fonts.status === 'loaded') return;
    let isGone = false;
    void document.fonts.ready.then(() => {
      if (!isGone) setHasFonts(true);
    });
    return () => {
      isGone = true;
    };
  }, []);

  return rows;
}
