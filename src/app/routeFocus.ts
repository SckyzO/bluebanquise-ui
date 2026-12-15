import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router';
import { focusHeading } from './focus';

// Where a page change must not take the focus: an open dialog, and what marks itself (the Director).
const KEEPS_FOCUS = '[role="dialog"], [role="alertdialog"], [data-keep-focus]';

/** Whether the focus sits where a page change must not take it: a dialog, or the Director. */
export function keepsFocus(): boolean {
  return document.activeElement?.closest(KEEPS_FOCUS) != null;
}

function scrollToTop(main: HTMLElement) {
  for (let node: HTMLElement | null = main; node !== null; node = node.parentElement) {
    node.scrollTop = 0;
  }
}

/**
 * After a page change (a new pathname, not a new search or hash), scrolls to the top and moves the
 * focus to the page's h1, or to `<main>` on a page with none. It waits one animation frame, so a
 * palette or a dialog that closed in the same update has already given the focus back.
 */
export function useRouteFocus() {
  const { pathname } = useLocation();
  const previous = useRef(pathname);
  useEffect(() => {
    if (previous.current === pathname) return;
    previous.current = pathname;
    const frame = requestAnimationFrame(() => {
      if (keepsFocus()) return;
      const main = document.querySelector<HTMLElement>('main');
      if (main !== null) scrollToTop(main);
      focusHeading(main?.querySelector<HTMLElement>('h1') ?? main);
    });
    return () => cancelAnimationFrame(frame);
  }, [pathname]);
}
