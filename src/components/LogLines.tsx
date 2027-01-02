import { LogViewer, type LogViewerProps } from '@sckyzo/cosmos-react';
import { useLayoutEffect, useRef, type KeyboardEvent } from 'react';
import { useWindow } from './table/widths';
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
 * go under the edge. So a log that follows is put back at its end, and a paused one near it.
 */
function useKeptPlace(follow: boolean, height: number, phone: boolean) {
  const scroller = useRef<HTMLDivElement>(null);
  const wasPhone = useRef(phone);
  useLayoutEffect(() => {
    const el = scroller.current;
    // On a phone it is the page that scrolls: a log that leaves it has no place of its own yet.
    const isNew = wasPhone.current && !phone;
    wasPhone.current = phone;
    if (!el || phone) return;
    const end = el.scrollHeight - el.clientHeight;
    if (follow) el.scrollTop = end;
    else if (isNew || end - el.scrollTop < PAUSED) el.scrollTop = end - PAUSED;
  }, [follow, height, phone]);
  return scroller;
}

/**
 * The lines of a log in a panel, as tall as the screen allows. On a phone, they are in the page,
 * wrapped, the newest first: a window that scrolls in a page that scrolls holds the finger. They
 * are then all drawn: give it few. `isLoading` says that a line over them tells so, for a moment.
 */
export function LogLines({
  isLoading = false,
  follow = true,
  ...props
}: Omit<LogViewerProps, 'height' | 'wrap' | 'order' | 'defaultFollow'> & { isLoading?: boolean }) {
  const { phone } = useWindow();
  const box = useRef<HTMLDivElement>(null);
  const height = useLinesHeight(box, !phone, isLoading);
  const scroller = useKeptPlace(follow, height, phone);
  return (
    <div ref={box} onKeyDown={keepEnter}>
      <LogViewer
        {...props}
        ref={scroller}
        follow={follow}
        height={phone ? 'auto' : height}
        wrap={phone}
        order={phone ? 'newest-first' : 'newest-last'}
      />
    </div>
  );
}
