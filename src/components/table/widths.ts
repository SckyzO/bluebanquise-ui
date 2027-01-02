// The widths that change what a table shows: the same for every table.
import { useSyncExternalStore } from 'react';
import { usePreferences } from '../../app/preferencesContext';

/**
 * Whether the window is at least `px` wide. A browser prints by laying the page out at the width of
 * the paper: `onScreen` stays the screen's answer meanwhile, or a print would take columns away, and
 * the reader's filters with them. `now` is the paper's.
 */
export function widerThan(px: number) {
  const query = `(min-width: ${px}px)`;
  const now = () => window.matchMedia(query).matches;
  let last: boolean | undefined;
  return {
    subscribe: (listener: () => void) => {
      // `print` too: a window resized under the print dialog can be, by its end, on the paper's side
      // of the width, which then tells of no change.
      const lists = [query, 'print'].map((q) => window.matchMedia(q));
      for (const list of lists) list.addEventListener('change', listener);
      return () => {
        for (const list of lists) list.removeEventListener('change', listener);
      };
    },
    now,
    onScreen: () => {
      if (last === undefined || !window.matchMedia('print').matches) last = now();
      return last;
    },
  };
}

const PAST_PHONE = widerThan(640);
const TWO_COLUMNS = widerThan(820);
const FRAMED = widerThan(1024);
const ROOMY = widerThan(1400);
const WIDE = widerThan(1600);
const SPLIT = widerThan(1880);
const WIDEST = widerThan(1920);
const SPACIOUS = widerThan(2200);

export function useWindow(): {
  phone: boolean;
  roomy: boolean;
  wide: boolean;
  widest: boolean;
  /** Room for two columns of cards. */
  split: boolean;
  /** Room, in two columns, for every column of a table. */
  spacious: boolean;
} {
  // Of the paper too: a phone prints a table on A4, and cards on a paper under 640 px.
  const phone = !useSyncExternalStore(PAST_PHONE.subscribe, PAST_PHONE.now);
  const fromPhone = !useSyncExternalStore(PAST_PHONE.subscribe, PAST_PHONE.onScreen);
  const from1400 = useSyncExternalStore(ROOMY.subscribe, ROOMY.onScreen);
  const from1600 = useSyncExternalStore(WIDE.subscribe, WIDE.onScreen);
  const from1880 = useSyncExternalStore(SPLIT.subscribe, SPLIT.onScreen);
  const from1920 = useSyncExternalStore(WIDEST.subscribe, WIDEST.onScreen);
  const from2200 = useSyncExternalStore(SPACIOUS.subscribe, SPACIOUS.onScreen);
  // The boxed container of Customize caps the app at 1440 px, whatever the window.
  const boxed = usePreferences().appearance.container === 'boxed';
  // A phone's cards have no columns to drop: every one counts, and so does its filter. Its page has
  // one column of cards, though.
  return {
    phone,
    roomy: fromPhone || from1400,
    wide: fromPhone || (from1600 && !boxed),
    widest: fromPhone || (from1920 && !boxed),
    split: from1880 && !boxed,
    spacious: from2200 && !boxed,
  };
}

/** Room for two small cards side by side: where `roomy` starts, and never on a phone. */
export const usePaired = () => useSyncExternalStore(ROOMY.subscribe, ROOMY.onScreen);

/** Room for a drawer of two columns. Under it, the drawer has one, as on a phone. */
export const useTwoColumns = () =>
  useSyncExternalStore(TWO_COLUMNS.subscribe, TWO_COLUMNS.onScreen);

/** Whether the list of Hosts scrolls in a frame of its own (components/frame.ts): Tailwind's `lg`. */
export const useFramed = () => useSyncExternalStore(FRAMED.subscribe, FRAMED.onScreen);

/**
 * A column as wide as the longest of these names, in bounds: `least` and 12, in rem. 0.525rem is a
 * mono character at the text size of a cell, 2rem the padding of the cell.
 */
export function nameWidth(names: readonly string[], least = 6): string {
  const longest = names.reduce((most, name) => Math.max(most, name.length), 0);
  return `${Math.min(12, Math.max(least, longest * 0.525 + 2))}rem`;
}
