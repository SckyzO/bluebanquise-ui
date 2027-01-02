// The widths of the drawers, and the room a page leaves for one: the one place that chooses them.
import { useSyncExternalStore } from 'react';
import { widerThan } from './table/widths';

/**
 * From here on, a drawer has the room to be wider. 2400 and not 2560: a browser with a side bar on a
 * screen of 2560 px keeps the same drawers.
 */
const LARGE = widerThan(2400);

/**
 * `read` one thing (a log line, an alert, a plan, a rack, the look of the Overview), `work` on it (an
 * issue, a probe to test, the widgets), `wide` for two columns. `room` is the margin of a page that
 * makes room for a `read` drawer: its width less 0.5rem, which the padding of the page more than
 * covers. Under 1280 px the page has no room to give.
 */
const WIDTHS = {
  read: 'w-[28rem]',
  work: 'w-[45rem]',
  wide: 'w-[64rem]',
  room: 'xl:me-110',
};
const LARGE_WIDTHS: typeof WIDTHS = {
  read: 'w-[32.5rem]',
  work: 'w-[49rem]',
  wide: 'w-[80rem]',
  room: 'xl:me-128',
};

export type DrawerWidth = 'read' | 'work' | 'wide';

/** The classes of this window. */
export const useDrawerWidths = () =>
  useSyncExternalStore(LARGE.subscribe, LARGE.onScreen) ? LARGE_WIDTHS : WIDTHS;
