import { useEffect } from 'react';
import type { Director } from '../sim/director';

/** True when the key goes to a field the user is typing in. */
function isTyping(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
  );
}

/**
 * The presenter's keys: Shift + D shows or hides the card, → and Page Down run the next step of
 * the scenario chosen, the card shown or not (a remote clicker works with it hidden). None of them
 * acts while the user types in a field.
 */
export function useDirectorKeys(director: Director, toggle: () => void): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.shiftKey && e.key.toLowerCase() === 'd') {
        toggle();
      } else if (e.key === 'ArrowRight' || e.key === 'PageDown') {
        if (director.getState().scenario === null) return;
        e.preventDefault();
        director.next();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [director, toggle]);
}
