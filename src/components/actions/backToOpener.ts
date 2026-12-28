import type { RefObject } from 'react';

/**
 * Where the dialog of a menu item gives the focus back, read as it closes: the menu's button while
 * it is on the page, else what `fallback` gives.
 */
export function backToOpener(
  opener: RefObject<HTMLElement | null>,
  fallback: () => HTMLElement | null
): RefObject<HTMLElement | null> {
  return {
    get current() {
      const el = opener.current;
      return el?.isConnected === true ? el : fallback();
    },
    set current(_) {},
  };
}
