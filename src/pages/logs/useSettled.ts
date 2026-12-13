import { useEffect, useState } from 'react';

/**
 * `value` once it has held for `delayMs`: the first value at once, then the last of a burst of
 * changes. A field the user types in asks the source once per pause, not once per key.
 */
export function useSettled<T>(value: T, delayMs: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return settled;
}
