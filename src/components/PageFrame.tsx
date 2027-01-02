import type { ReactNode, Ref } from 'react';
import { HANDS_ON } from './frame';

/**
 * What a page holds, from its head down, 24 px apart; the tabs leave 20 px under them by themselves.
 * `isTight` is for the Overview and for a host: 20 px, to show the Overview of each whole in more
 * windows. `fills` gives what it holds the height of the screen (frame.ts).
 */
export function PageFrame({
  ref,
  isTight = false,
  fills = false,
  children,
}: {
  ref?: Ref<HTMLDivElement>;
  isTight?: boolean;
  fills?: boolean;
  children: ReactNode;
}) {
  return (
    <div
      ref={ref}
      className={`flex flex-col ${isTight ? 'gap-5' : 'gap-6'} ${fills ? HANDS_ON : ''}`}
      data-fills-page={fills || undefined}
    >
      {children}
    </div>
  );
}
