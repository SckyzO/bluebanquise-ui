import { useEffect } from 'react';
import type { Director } from '../sim/director';
import { inWidget, isTyping } from './keys';

/**
 * The presenter's keys: Shift + D shows or hides the card, → and Page Down run the next step of
 * the scenario chosen, the card shown or not (a remote clicker works with it hidden). None of them
 * acts while the user types in a field, and the arrows stay with a widget that uses them (tabs,
 * radios, menus, sliders…) or that already handled the key (the cells of the cluster map).
 */
export function useDirectorKeys(director: Director, toggle: () => void): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || isTyping(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.shiftKey && e.key.toLowerCase() === 'd') {
        toggle();
      } else if ((e.key === 'ArrowRight' || e.key === 'PageDown') && !inWidget(e.target)) {
        if (director.getState().scenario === null) return;
        e.preventDefault();
        director.next();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [director, toggle]);
}
