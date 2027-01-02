import { LogViewer, type LogViewerProps } from '@sckyzo/cosmos-react';
import { useLayoutEffect, useRef, type KeyboardEvent } from 'react';
import { useLinesHeight } from './useLinesHeight';

/**
 * Enter on a line opens it on the way down, and the focus goes into what has opened: without this,
 * the browser then gives the same key to the button that has the focus there (cosmos#934).
 * A line is no `<button>`: the real ones, "Jump to latest" among them, keep their Enter.
 */
function keepEnter(event: KeyboardEvent<HTMLElement>) {
  const isLine = (event.target as HTMLElement).matches('[role="button"]:not(button)');
  if (event.key === 'Enter' && isLine) event.preventDefault();
}

/** How far from its end a log stays paused, in px: Cosmos starts it again from 24 px on. */
const PAUSED = 48;

/**
 * Cosmos takes a log for one of a fixed height. In a taller one, the browser moves the lines, which
 * it reads as the reader back at the end, and the log goes again; in a lower one, the newest lines
 * go under the edge. So a log that follows is put back at its end, and a paused one near it
 * (cosmos#941).
 */
function useKeptPlace(follow: boolean, height: number, phone: boolean) {
  const scroller = useRef<HTMLDivElement>(null);
  const before = useRef({ height, phone });
  useLayoutEffect(() => {
    const el = scroller.current;
    // On a phone it is the page that scrolls: a log that leaves it has no place of its own yet.
    const isNew = before.current.phone && !phone;
    const lost = Math.max(0, before.current.height - height);
    before.current = { height, phone };
    if (!el || phone) return;
    const end = el.scrollHeight - el.clientHeight;
    // The browser rounds these heights, not always the position: 2 px to spare.
    const wasNear = end - el.scrollTop - lost <= PAUSED + 2;
    if (follow) el.scrollTop = end;
    else if (end > PAUSED && (isNew || wasNear)) el.scrollTop = end - PAUSED;
  }, [follow, height, phone]);
  return scroller;
}

/**
 * The lines of a log in a panel, as tall as the screen allows. On a phone, they are in the page,
 * wrapped, the newest first unless `order` says otherwise: a window that scrolls in a page that
 * scrolls holds the finger. They are then all drawn: give it few. `phone` comes from where they are
 * cut, so that both change at once. `isLoading`: a line over them says so, for a moment.
 */
export function LogLines({
  phone,
  isLoading = false,
  follow = true,
  ...props
}: Omit<LogViewerProps, 'height' | 'wrap' | 'defaultFollow'> & {
  phone: boolean;
  isLoading?: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const height = useLinesHeight(box, !phone, isLoading);
  const scroller = useKeptPlace(follow, height, phone);
  return (
    <div ref={box} onKeyDown={keepEnter}>
      <LogViewer
        order={phone ? 'newest-first' : 'newest-last'}
        {...props}
        ref={scroller}
        follow={follow}
        height={phone ? 'auto' : height}
        wrap={phone}
      />
    </div>
  );
}
