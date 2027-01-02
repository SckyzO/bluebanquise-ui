import { Button } from '@sckyzo/cosmos-react';
import { useLayoutEffect, useRef } from 'react';

const REASON_ID = 'save-reason';
/** What stays clear around the bar, in px: as much under it, where `bottom-4` holds it, as above. */
const GAP = 16;

/**
 * Save and Discard, in a bar that is there only while there is something to save. It stays at the
 * bottom of the screen, and under the last card once the page is at its end. It says how many
 * changes there are and where, or the reason Save does not save.
 */
export function SaveBar({
  changes,
  tabs,
  reason,
  onSave,
  onDiscard,
}: {
  changes: number;
  /** The names of the tabs that hold the changes. */
  tabs: readonly string[];
  reason: string | null;
  onSave: () => void;
  onDiscard: () => void;
}) {
  const bar = useRef<HTMLDivElement>(null);

  // What the browser scrolls to, a field reached by Tab for one, stops above the bar. What
  // scrolls depends on the width, `main` or a box around it, so each of them keeps the place.
  useLayoutEffect(() => {
    const el = bar.current!;
    const scrollers: HTMLElement[] = [];
    for (let s = el.parentElement; s !== null; s = s.parentElement) scrollers.push(s);
    const keepFree = () => {
      for (const s of scrollers) s.style.scrollPaddingBottom = `${el.offsetHeight + 2 * GAP}px`;
    };
    keepFree();
    // The bar comes over the field whose change brought it: that field moves above.
    const field = document.activeElement;
    if (
      field?.closest('form') &&
      field.getBoundingClientRect().bottom > el.getBoundingClientRect().top
    )
      field.scrollIntoView({ block: 'nearest' });
    // Its text takes one line or more.
    const size = new ResizeObserver(keepFree);
    size.observe(el);
    return () => {
      size.disconnect();
      for (const s of scrollers) s.style.scrollPaddingBottom = '';
    };
  }, []);

  return (
    <div
      ref={bar}
      role="region"
      aria-label="Unsaved changes"
      className="sticky bottom-4 z-20 mt-6 flex flex-wrap items-center gap-2 rounded-2xl border border-(--color-border) bg-white px-4 py-3 shadow-lg dark:bg-gray-900"
    >
      <span className="me-auto flex items-center gap-2 text-sm max-sm:w-full">
        <span className="size-2 shrink-0 rounded-full bg-amber-500" aria-hidden />
        <span id={REASON_ID}>
          {reason ??
            `${changes} ${changes === 1 ? 'change' : 'changes'} not saved, on ${tabs.join(', ')}`}
        </span>
      </span>
      <Button variant="secondary" onClick={onDiscard}>
        Discard
      </Button>
      <Button
        className="max-sm:flex-1"
        aria-describedby={reason === null ? undefined : REASON_ID}
        onClick={onSave}
      >
        Save changes
      </Button>
    </div>
  );
}
