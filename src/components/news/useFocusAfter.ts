import { useEffect, useRef } from 'react';

/**
 * The props of what holds the news. `canHold`: it has a link or a button. Once it has none left and
 * the focus was in it, because its news was seen or is over, `give` has to find another place.
 */
export function useFocusAfter(canHold: boolean, give: () => void) {
  const hasFocus = useRef(false);
  useEffect(() => {
    if (canHold || !hasFocus.current) return;
    hasFocus.current = false;
    give();
  }, [canHold, give]);
  return {
    onFocus: () => void (hasFocus.current = true),
    onBlur: () => void (hasFocus.current = false),
  };
}
