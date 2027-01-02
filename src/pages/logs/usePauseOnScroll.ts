import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';

/** How far from its top a page still is at the top, in px. */
const TOP = 24;

/**
 * For `lines`, the newest first, in a page that scrolls: a new one would push down the one that is
 * read. They stop once the reader has scrolled past the newest, and go again at the top of the page,
 * even with no line left to show. Not when a button stopped them. `part`: what the page always has.
 */
export function usePauseOnScroll(
  { lines, part }: Record<'lines' | 'part', RefObject<HTMLElement | null>>,
  isOn: boolean,
  paused: boolean,
  onPaused: (paused: boolean) => void
) {
  /** Of the pause that a scroll made: what scrolled, and how tall the lines were. */
  const made = useRef<{ page: Element; height: number } | null>(null);
  const latest = useRef(onPaused);
  useEffect(() => {
    latest.current = onPaused;
  });
  useLayoutEffect(() => {
    if (!paused) made.current = null;
    else if (made.current && lines.current) {
      // "Jump to latest" has come over the lines, which stay where they are on the screen.
      made.current.page.scrollTop += lines.current.offsetHeight - made.current.height;
    }
  }, [lines, paused]);
  useEffect(() => {
    if (!isOn) return;
    const onScroll = ({ target: page }: Event) => {
      // An element scrolls the page, never the window; what scrolls in the lines is not the page.
      if (!(page instanceof Element) || !part.current || !page.contains(part.current)) return;
      if (paused) {
        if (made.current && page.scrollTop <= TOP) latest.current(false);
      } else if (
        lines.current &&
        lines.current.getBoundingClientRect().top < page.getBoundingClientRect().top
      ) {
        made.current = { page, height: lines.current.offsetHeight };
        latest.current(true);
      }
    };
    // A scroll does not bubble: heard on its way down, whatever element it is.
    document.addEventListener('scroll', onScroll, { capture: true, passive: true });
    return () => document.removeEventListener('scroll', onScroll, { capture: true });
  }, [lines, part, isOn, paused]);
}
