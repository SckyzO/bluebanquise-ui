import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router';
import { focusHeading } from './focus';

// Where a page change must not take the focus: an open dialog, and what marks itself (the Director).
const KEEPS_FOCUS = '[role="dialog"], [role="alertdialog"], [data-keep-focus]';

/** Whether the focus sits where a page change must not take it: a dialog, or the Director. */
export function keepsFocus(): boolean {
  return document.activeElement?.closest(KEEPS_FOCUS) != null;
}

export function scrollToTop(main: HTMLElement) {
  for (let node: HTMLElement | null = main; node !== null; node = node.parentElement) {
    node.scrollTop = 0;
  }
}

/** Whether the focus sits in the element the URL's hash names: the page has already taken it there. */
function inHashTarget(hash: string): boolean {
  if (hash.length < 2) return false;
  let id = hash.slice(1);
  try {
    id = decodeURIComponent(id);
  } catch {
    // A hash that is not valid percent-encoding names the element as it is written.
  }
  const target = document.getElementById(id);
  return target !== null && target.contains(document.activeElement);
}

/**
 * After a page change (a new pathname, not a new search or hash), scrolls to the top and moves the
 * focus to the page's h1, or to `<main>` on a page with none. It waits one animation frame, so a
 * palette or a dialog that closed in the same update has already given the focus back. A page
 * that has put the focus in the element its hash names keeps it, and the scroll that brought it
 * into view.
 */
export function useRouteFocus() {
  const { pathname, hash } = useLocation();
  // The hash as of the last render, which the frame reads: the effect below is declared after.
  const hashNow = useRef(hash);
  useEffect(() => {
    hashNow.current = hash;
  });
  const previous = useRef(pathname);
  useEffect(() => {
    if (previous.current === pathname) return;
    previous.current = pathname;
    const frame = requestAnimationFrame(() => {
      if (keepsFocus() || inHashTarget(hashNow.current)) return;
      const main = document.querySelector<HTMLElement>('main');
      if (main !== null) scrollToTop(main);
      focusHeading(main?.querySelector<HTMLElement>('h1') ?? main);
    });
    return () => cancelAnimationFrame(frame);
  }, [pathname]);
}
