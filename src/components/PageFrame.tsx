import type { ReactNode, Ref } from 'react';
import { HANDS_ON } from './frame';

/**
 * What a page holds. Its head, which comes first, has 20 px under it on every page, as the tabs do,
 * and what follows is 24 px apart. `isTight` makes that 20 too, for the Overview and for a host,
 * whose Overview is then seen whole in more windows. `fills` gives what it holds the height of the
 * screen (frame.ts).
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
      className={`flex flex-col ${isTight ? 'gap-5' : 'gap-6 *:first:-mb-1'} ${fills ? HANDS_ON : ''}`}
      data-fills-page={fills || undefined}
    >
      {children}
    </div>
  );
}
