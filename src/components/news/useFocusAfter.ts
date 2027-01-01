import { useEffect, useRef } from 'react';

/**
 * The props of what holds the news: once it goes with the focus in it, because its news was seen or
 * is over, `give` has to find another place for the focus.
 */
export function useFocusAfter(isShown: boolean, give: () => void) {
  const hasFocus = useRef(false);
  useEffect(() => {
    if (isShown || !hasFocus.current) return;
    hasFocus.current = false;
    give();
  }, [isShown, give]);
  return {
    onFocus: () => void (hasFocus.current = true),
    onBlur: () => void (hasFocus.current = false),
  };
}
