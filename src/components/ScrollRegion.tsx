import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';

// A panel body that scrolls inside its card. Named, and a tab stop while it has something to
// scroll, so the keyboard scrolls it too. Where it grows with the page (below xl), it scrolls
// nothing and takes no tab stop.
export function ScrollRegion({ label, children }: { label: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const scrolls = useOverflows(ref);
  return (
    <div
      ref={ref}
      role="region"
      aria-label={label}
      tabIndex={scrolls ? 0 : undefined}
      className="-mx-1 -mt-1 min-h-0 flex-1 scroll-pb-1 overflow-y-auto"
    >
      {/* The content's own box, so the observer sees it grow as well as the region resize. A
          flow root keeps the trailing negative margin of Cosmos's lists inside it. Its padding, which
          the region's margin takes back, is the room of the focus ring of what touches its edge; at
          the bottom, the region scrolls that much further. */}
      <div className="flow-root px-1 pt-1">{children}</div>
    </div>
  );
}

function useOverflows(ref: RefObject<HTMLDivElement | null>): boolean {
  const [overflows, setOverflows] = useState(false);
  useLayoutEffect(() => {
    const region = ref.current;
    if (region === null) return;
    const content = region.firstElementChild;
    if (!(content instanceof HTMLElement)) return;
    // The content's height, not scrollHeight: Cosmos's lists keep 32 px of padding under their
    // last item, cancelled by a negative margin, which scrollHeight still counts. Below xl the
    // region would then seem to overflow by those 32 px with nothing to show.
    const measure = () => setOverflows(content.offsetHeight > region.clientHeight);
    const observer = new ResizeObserver(measure);
    observer.observe(region);
    observer.observe(content);
    measure();
    return () => observer.disconnect();
  }, [ref]);
  return overflows;
}
