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

/** How much of the first data is there: `some` once what is missing may not come soon. */
export type FirstData = 'none' | 'some' | 'all';
const IN_ORDER: readonly FirstData[] = ['none', 'some', 'all'];

function dataOf({ asOf, failure }: ReadState): FirstData {
  // A pack that the site does not have has said all it will.
  if (asOf !== null || failure?.kind === 'absent') return 'all';
  return holds(failure) ? 'some' : 'none';
}

/**
 * Whether all that sets the heights of the page has answered once: the host list, the alerts, the
 * store and the packs, with the hosts of two of them for a role that reads them (`canRead`).
 */
export function firstDataOf({ reads }: Pick<Snapshot, 'reads'>, canRead: boolean): FirstData {
  const needed = [
    reads.inventory,
    reads.alerts,
    reads.board,
    reads.supervisionSummary,
    reads.operationSummary,
    reads.slurmSummary,
  ];
  // The list of hosts of a pack is asked for once its summary has answered.
  if (canRead && reads.supervisionSummary.asOf !== null) needed.push(reads.supervisionHosts);
  if (canRead && reads.slurmSummary.asOf !== null) needed.push(reads.slurmHosts);
  const parts = needed.map(dataOf);
  return IN_ORDER.find((data) => parts.includes(data))!;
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

/** The choices of Customize that change the height of a line, as Cosmos sets them on the page. */
const LINE_ATTRIBUTES = ['data-text-size', 'data-density', 'data-font'];
/** How long the page keeps one width before it counts: the sidebar folds in many steps. */
const STILL_MS = 150;

/** A number that changes when something other than the window has changed the heights of the page. */
function useLayoutTurn(inList: RefObject<Element | null>): number {
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    const again = () => setTurn((n) => n + 1);
    const lines = new MutationObserver(again);
    lines.observe(document.documentElement, { attributeFilter: LINE_ATTRIBUTES });

    const page = inList.current && scrollerOf(inList.current);
    if (!(page instanceof HTMLElement)) return () => lines.disconnect();
    let width = page.offsetWidth;
    let timer: number | undefined;
    const widths = new ResizeObserver(() => {
      window.clearTimeout(timer);
      if (page.offsetWidth === width) return;
      timer = window.setTimeout(() => {
        width = page.offsetWidth;
        again();
      }, STILL_MS);
    });
    widths.observe(page);
    return () => {
      lines.disconnect();
      widths.disconnect();
      window.clearTimeout(timer);
    };
  }, [inList]);
  return turn;
}

/**
 * The most rows that the list may have, `most` at most. It is settled before the page is painted:
 * the list is drawn with each number in turn, from the most, and measured. Then again when the
 * window, its layout or `settledFor` changes, and when the first data is there. Never because a row
 * came or went: while `isMeasured`, the list keeps the room of the rows and of the links that it
 * does not have.
 * Until the fonts are there, a row is a little lower: they settle it again too.
 *
 * @param isOn Whether the number follows the window: `most` otherwise.
 * @param inList An element of the list's card.
 */
export function useFittingRows({
  isOn,
  most,
  isSplit,
  firstData,
  settledFor,
  inList,
}: {
  isOn: boolean;
  most: number;
  /** Whether the page has two columns of cards: it can then fit whole. */
  isSplit: boolean;
  firstData: FirstData;
  settledFor: string;
  inList: RefObject<Element | null>;
}): { rows: number; isMeasured: boolean } {
  const size = useSyncExternalStore(onResize, windowSize);
  const turn = useLayoutTurn(inList);
  const [fonts, setFonts] = useState(0);
  // A source that stops later takes nothing back.
  const [data, setData] = useState(firstData);
  if (IN_ORDER.indexOf(firstData) > IN_ORDER.indexOf(data)) setData(firstData);

  const key = [isOn, most, isSplit, size, turn, fonts, data, settledFor].join(' ');
  // Measured from the second drawing: the map in Dots gets its size once it is on the page.
  const start = { key, rows: most, past: [] as number[], isDrawn: false, isSettled: !isOn };
  const [held, setHeld] = useState(start);
  let now = held;
  if (held.key !== key) {
    now = start;
    setHeld(start);
  }
  const { rows, past, isDrawn, isSettled } = now;

  useLayoutEffect(() => {
    if (isSettled) return;
    const measure = () => {
      if (!isDrawn) {
        setHeld({ key, rows, past, isDrawn: true, isSettled });
        return;
      }
      const list = inList.current?.closest('section');
      const page = list && scrollerOf(list);
      if (!page) {
        // Nothing scrolls around the list: it has all its rows.
        setHeld({ key, rows, past, isDrawn, isSettled: true });
        return;
      }
      const px = pastWindow(list, page, isSplit);
      const all = [...past, px];
      const isLast = px <= 0 || rows === LEAST;
      const next = isLast ? fittingRows(all, most) : rows - 1;
      setHeld({ key, rows: next, past: all, isDrawn, isSettled: isLast });
    };
    measure();
  }, [isSettled, isDrawn, key, rows, past, most, isSplit, inList]);

  // After each measure, since what it draws is what asks for a font. jsdom has none.
  useEffect(() => {
    if (!('fonts' in document) || document.fonts.status === 'loaded') return;
    let isGone = false;
    void document.fonts.ready.then(() => {
      if (!isGone) setFonts((n) => n + 1);
    });
    return () => {
      isGone = true;
    };
  }, [key]);

  return { rows, isMeasured: !isSettled };
}
