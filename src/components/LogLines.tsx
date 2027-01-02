import { LogViewer, type LogViewerProps } from '@sckyzo/cosmos-react';
import { useDeferredValue, useRef } from 'react';
import { useLinesHeight } from './useLinesHeight';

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
  // On a phone turned on its side, the newest line goes from the top to the end, and Cosmos keeps a
  // paused log at its top, now the oldest (cosmos#946). So it follows for one render, which takes it
  // to its end.
  const wasPhone = useDeferredValue(phone);
  return (
    <div ref={box}>
      <LogViewer
        order={phone ? 'newest-first' : 'newest-last'}
        {...props}
        follow={follow || (wasPhone && !phone)}
        height={phone ? 'auto' : height}
        wrap={phone}
      />
    </div>
  );
}
