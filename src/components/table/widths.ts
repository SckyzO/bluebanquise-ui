// The widths that change what a table shows: the same three for every table.
import { useSyncExternalStore } from 'react';
import { usePreferences } from '../../app/preferencesContext';

/**
 * Whether the window is at least `px` wide. A browser prints by laying the page out at the width of
 * the paper: the answer stays the screen's meanwhile, or a print would take columns away, and the
 * reader's filters with them.
 */
function widerThan(px: number) {
  const query = `(min-width: ${px}px)`;
  let onScreen: boolean | undefined;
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
    matches: () => {
      if (onScreen === undefined || !window.matchMedia('print').matches) {
        onScreen = window.matchMedia(query).matches;
      }
      return onScreen;
    },
  };
}

const PAST_PHONE = widerThan(640);
const ROOMY = widerThan(1400);
const WIDE = widerThan(1600);

export function useWindow(): { phone: boolean; wide: boolean; roomy: boolean } {
  const phone = !useSyncExternalStore(PAST_PHONE.subscribe, PAST_PHONE.matches);
  const from1400 = useSyncExternalStore(ROOMY.subscribe, ROOMY.matches);
  const from1600 = useSyncExternalStore(WIDE.subscribe, WIDE.matches);
  // The boxed container of Customize caps the app at 1440 px, whatever the window.
  const boxed = usePreferences().appearance.container === 'boxed';
  // A phone's cards have no columns to drop: every one counts, and so does its filter.
  return { phone, wide: phone || (from1600 && !boxed), roomy: phone || from1400 };
}
