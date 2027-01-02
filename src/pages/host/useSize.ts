import { useLayoutEffect, useState, type RefObject } from 'react';

/**
 * What `read` says of an element, read before the page is painted, then again each time the element
 * changes size. Null before the first reading: an element without a size, as all are in jsdom, has
 * none.
 */
export function useSize<T extends string | number>(
  ref: RefObject<HTMLElement | null>,
  read: (size: { width: number; height: number }) => T
): T | null {
  const [value, setValue] = useState<T | null>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    if (element === null) return;
    const measure = () => {
      const { clientWidth: width, clientHeight: height } = element;
      if (width > 0 && height > 0) setValue(read({ width, height }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref, read]);
  return value;
}
