import { LogViewer, type LogViewerProps } from '@sckyzo/cosmos-react';
import { useRef, type KeyboardEvent } from 'react';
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

/**
 * The lines of a log in a panel, as tall as the screen allows. On a phone, they are in the page,
 * wrapped, the newest first unless `order` says otherwise: a window that scrolls in a page that
 * scrolls holds the finger. They are then all drawn: give it few.
 */
export function LogLines(props: Omit<LogViewerProps, 'height' | 'wrap'>) {
  const { phone } = useWindow();
  const box = useRef<HTMLDivElement>(null);
  const height = useLinesHeight(box, !phone);
  return (
    <div ref={box} onKeyDown={keepEnter}>
      <LogViewer
        order={phone ? 'newest-first' : 'newest-last'}
        {...props}
        height={phone ? 'auto' : height}
        wrap={phone}
      />
    </div>
  );
}
