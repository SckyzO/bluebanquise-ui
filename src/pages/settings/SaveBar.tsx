import { Button } from '@sckyzo/cosmos-react';
import { useLayoutEffect, useRef, type RefObject } from 'react';
import { ACTION_ICONS } from '../../components/actionIcons';

const REASON_ID = 'save-reason';
/** What stays clear above the bar, in px: as much as under it. */
const GAP = 16;
/**
 * The least that holds its two buttons. Beside a drawer that leaves less, as in a window of 1024 px,
 * it keeps its width, and the drawer covers it.
 */
const LEAST = 236;

// Below these widths of the window the page reaches the Director, by the width of the page.
const ABOVE_PILL = {
  usual: 'max-[1800px]:[body:has([role=group][data-director])_&]:pb-17',
  wide: 'max-[2240px]:[body:has([role=group][data-director])_&]:pb-17',
};
const BESIDE_CARD = {
  usual: 'sm:max-[2016px]:[body:has(section[data-director])_&]:me-2',
  wide: 'sm:max-[2456px]:[body:has(section[data-director])_&]:me-2',
};

/**
 * Save and Discard, in a bar that is there only while there is something to save. It stays at the
 * bottom of the screen, and under the last card once the page is at its end. It says how many
 * changes there are and where, or the reason Save does not save.
 *
 * The Director of the demo floats in the corner of its buttons, on a window where the page reaches
 * that corner: they move to the left of its card, and the bar goes above its pill. Beside an open
 * drawer, the bar ends where the drawer starts.
 */
export function SaveBar({
  wide,
  changes,
  tabs,
  reason,
  lastUsed,
  drawer = null,
  onSave,
  onDiscard,
}: {
  /** The page is the wider one of the node map, which reaches the Director on larger windows. */
  wide: boolean;
  changes: number;
  /** The names of the tabs that hold the changes. */
  tabs: readonly string[];
  reason: string | null;
  /** The control of the form last used: the bar never covers it. */
  lastUsed: RefObject<HTMLElement | null>;
  /** The title of the drawer that is open over the page. */
  drawer?: HTMLElement | null;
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
      for (const s of scrollers) s.style.scrollPaddingBottom = `${el.offsetHeight + GAP}px`;
      // The bar comes, or grows, over the control whose change did it: that control moves above.
      const control = lastUsed.current?.getBoundingClientRect();
      const place = el.getBoundingClientRect();
      if (control && control.bottom > place.top && control.top < place.bottom)
        lastUsed.current!.scrollIntoView({ block: 'nearest' });
    };
    keepFree();
    // Its text takes one line or more, and the pill of the Director comes and goes under it.
    const size = new ResizeObserver(keepFree);
    size.observe(el, { box: 'border-box' });
    return () => {
      size.disconnect();
      for (const s of scrollers) s.style.scrollPaddingBottom = '';
    };
  }, [lastUsed]);

  useLayoutEffect(() => {
    const panel = drawer?.closest<HTMLElement>('[role="dialog"]');
    if (!panel) return;
    const el = bar.current!;
    const card = el.firstElementChild as HTMLElement;
    const makeRoom = () => {
      const { left, right } = el.getBoundingClientRect();
      // Where it starts once it has slid in.
      const end = document.documentElement.clientWidth - panel.offsetWidth - GAP;
      card.style.marginInlineEnd = end - left < LEAST ? '' : `${Math.max(0, right - end)}px`;
    };
    makeRoom();
    // The window and the side bar change the one or the other.
    const size = new ResizeObserver(makeRoom);
    size.observe(el);
    size.observe(panel);
    window.addEventListener('resize', makeRoom);
    return () => {
      size.disconnect();
      window.removeEventListener('resize', makeRoom);
      card.style.marginInlineEnd = '';
    };
  }, [drawer]);

  return (
    <div
      ref={bar}
      className={`pointer-events-none sticky bottom-0 z-20 mt-6 -mb-4 pb-4 ${ABOVE_PILL[wide ? 'wide' : 'usual']}`}
    >
      <div
        role="region"
        aria-label="Unsaved changes"
        className="pointer-events-auto flex flex-wrap items-center gap-2 rounded-2xl border border-(--color-border) bg-white px-4 py-3 shadow-lg dark:bg-gray-900"
      >
        <span
          className={`me-auto flex items-center gap-2 text-sm max-sm:w-full ${BESIDE_CARD[wide ? 'wide' : 'usual']}`}
        >
          <span className="size-2 shrink-0 rounded-full bg-amber-500" aria-hidden />
          <span id={REASON_ID}>
            {reason ??
              `${changes} ${changes === 1 ? 'change' : 'changes'} not saved, on ${tabs.join(', ')}`}
          </span>
        </span>
        <Button variant="secondary" icon={ACTION_ICONS.discard} onClick={onDiscard}>
          Discard
        </Button>
        <Button
          className="max-sm:flex-1"
          icon={ACTION_ICONS.save}
          aria-describedby={reason === null ? undefined : REASON_ID}
          onClick={onSave}
        >
          Save changes
        </Button>
      </div>
    </div>
  );
}
