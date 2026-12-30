import { useCallback, useState } from 'react';
import { useSearchParams } from 'react-router';

/**
 * Whether the Director is on the screen, hidden until `?director=1` or the first toggle. The badge
 * of the top bar, Shift + D and the Director's own close button share it.
 */
export function useDirectorShown(): [shown: boolean, toggle: () => void] {
  const [params] = useSearchParams();
  const [shown, setShown] = useState(params.get('director') === '1');
  const toggle = useCallback(() => setShown((was) => !was), []);
  return [shown, toggle];
}
