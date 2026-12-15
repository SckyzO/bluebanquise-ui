// The run's line, at the end of the Needs attention band's heading line (spec sections 4 and 13):
// its progress, then its last status, in the band's one live region, with Stop while it goes. The
// region stays on the page, empty, while the band shows with no run: a screen reader reads a
// message put in a region it already knows, and may skip one that comes with its region.
import { Button, Spinner } from '@sckyzo/cosmos-react';
import { CircleCheck, CircleX, Square } from 'lucide-react';
import { useCallback, useEffect, useRef } from 'react';
import { focusHeading, focusIsLost, focusPageHeading } from '../../app/focus';
import type { RunView } from './useStepRun';

/**
 * The band's link, what else its status holds, else the band's heading. A band reduced to its line
 * has its heading for a screen reader only, which would show no focus ring: the page's `h1` takes
 * the focus then, as when no row is left (spec section 13).
 */
function focusBand(line: HTMLElement) {
  const status = line.closest<HTMLElement>('[data-band-status]');
  const link = [
    ...(status?.querySelectorAll<HTMLElement>('a[href], button:not(:disabled)') ?? []),
  ].find((el) => !line.contains(el));
  if (link !== undefined) link.focus();
  else if (line.closest('[data-band-alone]') !== null) focusPageHeading();
  else focusHeading(line.closest('section')?.querySelector<HTMLElement>('h2'));
}

// The text of the band alone, in the color its tint has: an AlertBanner's text, by intent.
const ALONE_TEXT = {
  going: 'text-blue-700 dark:text-blue-400',
  done: 'text-green-700 dark:text-green-400',
  stopped: 'text-red-700 dark:text-red-400',
};

/**
 * `alone` says the band has no row: the line is then the band, and reads in 14 px and in the color
 * of how the run goes, as the tint around it.
 */
export function RunLine({
  view,
  onStop,
  alone = false,
}: {
  view: RunView | null;
  onStop(): void;
  alone?: boolean;
}) {
  const going = view?.going === true;
  const line = useRef<HTMLDivElement>(null);
  // Set when Stop leaves the page with the focus: the run ended under it.
  const stopHadFocus = useRef(false);
  const stopRef = useCallback((stop: HTMLButtonElement | null) => {
    if (stop === null) return;
    // React calls this as Stop leaves, before it is removed: it still has the focus then.
    return () => {
      stopHadFocus.current = document.activeElement === stop;
    };
  }, []);
  useEffect(() => {
    if (!stopHadFocus.current) return;
    stopHadFocus.current = false;
    if (focusIsLost() && line.current !== null) focusBand(line.current);
  });

  // Beside the rows, the line has the look of the band's link, whose place it takes. It has the
  // height of its Stop from the start: the band does not move when a run starts or ends. How it
  // ended is drawn beside the words, which say it.
  const look =
    alone && view !== null
      ? `text-sm ${ALONE_TEXT[view.going ? 'going' : view.done ? 'done' : 'stopped']}`
      : 'text-xs text-(--color-text-secondary)';
  return (
    <div
      ref={line}
      className={`min-h-ctrl-28 flex flex-wrap items-center gap-2 font-medium ${look}`}
    >
      {going && (
        // The line says it: the spinner's own status would say "Loading" a second time.
        <div aria-hidden="true">
          <Spinner size="xs" />
        </div>
      )}
      {view !== null && !view.going && view.done && (
        <CircleCheck aria-hidden className="size-3.5 text-green-600 dark:text-green-400" />
      )}
      {view !== null && !view.going && !view.done && (
        <CircleX aria-hidden className="size-3.5 text-red-600 dark:text-red-400" />
      )}
      <p role="status">{view?.message}</p>
      {going && (
        <Button ref={stopRef} variant="secondary" size="xs" icon={Square} onClick={onStop}>
          Stop
        </Button>
      )}
    </div>
  );
}
