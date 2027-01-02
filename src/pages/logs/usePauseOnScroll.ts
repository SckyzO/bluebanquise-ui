import { useEffect, useRef, type RefObject } from 'react';

/** How far from its top a page still is at the top, in px. */
const TOP = 24;

/**
 * For the lines in `ref`, the newest first, in a page that scrolls: a new one would push down the
 * one that is read. They stop once the reader has scrolled past the newest, and go again at the top
 * of the page. Not when a button stopped them.
 */
export function usePauseOnScroll(
  ref: RefObject<HTMLElement | null>,
  isOn: boolean,
  paused: boolean,
  onPaused: (paused: boolean) => void
) {
  const isMine = useRef(false);
  const latest = useRef(onPaused);
  useEffect(() => {
    latest.current = onPaused;
    if (!paused) isMine.current = false;
  });
  useEffect(() => {
    if (!isOn) return;
    const onScroll = ({ target: page }: Event) => {
      const lines = ref.current;
      // An element scrolls the page, never the window; what scrolls in the lines is not the page.
      if (!lines || !(page instanceof Element) || !page.contains(lines)) return;
      if (!paused && lines.getBoundingClientRect().top < page.getBoundingClientRect().top) {
        isMine.current = true;
        latest.current(true);
      } else if (paused && isMine.current && page.scrollTop <= TOP) latest.current(false);
    };
    // A scroll does not bubble: heard on its way down, whatever element it is.
    document.addEventListener('scroll', onScroll, { capture: true, passive: true });
    return () => document.removeEventListener('scroll', onScroll, { capture: true });
  }, [ref, isOn, paused]);
}
