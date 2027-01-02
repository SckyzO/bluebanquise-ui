import type { ReactNode, Ref } from 'react';
import { HANDS_ON } from '../pages/hosts/frame';

/**
 * What a page holds, from its head down, 24 px apart; the tabs leave 20 px under them by themselves.
 * `isTight` is for the Overview alone, whose 20 px keep it whole in a window of 2560x1440. `fills`
 * gives what it holds the height of the screen (pages/hosts/frame.ts).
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
