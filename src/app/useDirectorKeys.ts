import { useEffect } from 'react';
import type { Director } from '../sim/director';
import { nextStep } from './nextStep';

/** True when the key goes to a field the user is typing in. */
function isTyping(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
  );
}

/**
 * The presenter's keys: Shift + D shows or hides the panel, → and Page Down run the next step
 * while it is open. None of them acts while the user types in a field.
 */
export function useDirectorKeys(director: Director, open: boolean, toggle: () => void): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.shiftKey && e.key.toLowerCase() === 'd') {
        toggle();
      } else if (open && (e.key === 'ArrowRight' || e.key === 'PageDown')) {
        if (director.getState().scenario === null) return;
        e.preventDefault();
        nextStep(director);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [director, open, toggle]);
}
