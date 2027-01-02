import { useRef, type RefObject } from 'react';

/** The control of `form` last used, which the save bar never covers. */
export function useLastUsed(form: RefObject<HTMLElement | null>) {
  const lastUsed = useRef<HTMLElement | null>(null);
  /**
   * The focus went to a control of the form, or a click did: Safari gives a button no focus for
   * it. What comes from a window of a control does not count.
   */
  const used = (target: EventTarget) => {
    if (!(target instanceof Element) || !form.current?.contains(target)) return;
    const control = target.closest<HTMLElement>('button, input, select, textarea');
    if (control !== null) lastUsed.current = control;
  };
  return { lastUsed, used };
}
