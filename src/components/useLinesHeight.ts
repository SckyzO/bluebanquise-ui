import { useLayoutEffect, useState, type RefObject } from 'react';

/** The panel ends with the screen when it leaves the lines this much, in px. */
const ENOUGH = 320;
/** However low the screen is. Also enough while lines load, so that the panel keeps its height. */
const LEAST = 200;
/** What shows of the page over and under a panel as tall as the screen. */
const AROUND = 24;

/**
 * The height of the lines, from the heights, in px, of what scrolls the page (`screen`), of the
 * page, of the panel and of the lines themselves (`box`). The page ends with the screen, or the
 * panel is as tall as the screen, seen whole after one scroll, when that would leave too little.
 */
export function linesHeight(
  at: { screen: number; page: number; panel: number; box: number },
  isLoading = false
) {
  // `clientHeight` is rounded: one px less, or the page might scroll by that much.
  const rest = at.screen - (at.page - at.box) - 1;
  const whole = at.screen - (at.panel - at.box) - 2 * AROUND;
  return Math.max(LEAST, Math.floor(rest >= (isLoading ? LEAST : ENOUGH) ? rest : whole));
}

/**
 * The height of the lines in `ref`, in the panel of a page. Measured again when the page changes
 * size: a banner that comes, a filter that wraps.
 */
export function useLinesHeight(
  ref: RefObject<HTMLElement | null>,
  isOn: boolean,
  isLoading: boolean
): number {
  const [height, setHeight] = useState(ENOUGH);
  useLayoutEffect(() => {
    const box = ref.current;
    const panel = box?.closest('section');
    const main = box?.closest('main');
    // Not `main`: under 1024 px it is stretched to the screen, and its parent scrolls.
    const page = main?.firstElementChild;
    if (!isOn || !box || !panel || !main || !page) return;
    const scrollers = [main, main.parentElement!];
    const measure = () => {
      const screen =
        scrollers.find((el) => /auto|scroll/.test(getComputedStyle(el).overflowY)) ?? main;
      const heightOf = (el: Element) => el.getBoundingClientRect().height;
      setHeight(
        linesHeight(
          {
            screen: screen.clientHeight,
            page: heightOf(page),
            panel: heightOf(panel),
            box: heightOf(box),
          },
          isLoading
        )
      );
    };
    measure();
    const sizes = new ResizeObserver(measure);
    for (const el of [page, ...scrollers]) sizes.observe(el);
    return () => sizes.disconnect();
  }, [ref, isOn, isLoading]);
  return height;
}
