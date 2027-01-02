// The run's line: its last status in a live region, with Stop while it goes. The page holds one on
// a screen: the to-do card's on the Overview while it shows, else the next line's. The region stays
// on the page, empty, while there is no run: a screen reader reads a message put in a region it
// already knows, and may skip one that comes with its region.
import { Button, Spinner } from '@sckyzo/cosmos-react';
import { CircleCheck, CircleX } from 'lucide-react';
import { useCallback, useEffect, useRef } from 'react';
import { ACTION_ICONS } from '../../components/actionIcons';
import { focusIsLost, focusPageHeading } from '../../app/focus';
import type { RunView } from './useStepRun';

// The text of the line, in the color its tint has: an AlertBanner's text, by intent.
const TONE_TEXT = {
  going: 'text-blue-700 dark:text-blue-400',
  done: 'text-green-700 dark:text-green-400',
  stopped: 'text-red-700 dark:text-red-400',
};

/**
 * With no `view` the line is empty and takes no room. It has the height of its Stop from the start:
 * what holds it does not move when a run starts or ends. How the run ended is drawn beside the
 * words, which say it. When the run ends while Stop has the focus, `afterStop` moves it: by
 * default to the page's `h1`.
 */
export function RunLine({
  view,
  onStop,
  afterStop = focusPageHeading,
}: {
  view: RunView | null;
  onStop(): void;
  afterStop?(): void;
}) {
  const going = view?.going === true;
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
    if (focusIsLost()) afterStop();
  });

  const look =
    view === null
      ? 'sr-only'
      : `min-h-ctrl-28 flex flex-wrap items-center gap-2 text-sm font-medium ${TONE_TEXT[view.going ? 'going' : view.done ? 'done' : 'stopped']}`;
  return (
    <div className={look}>
      {/* The line says it: the spinner's own status would say "Loading" a second time. */}
      {going && <Spinner size="xs" decorative />}
      {view !== null && !view.going && view.done && (
        <CircleCheck aria-hidden className="size-3.5 text-green-600 dark:text-green-400" />
      )}
      {view !== null && !view.going && !view.done && (
        <CircleX aria-hidden className="size-3.5 text-red-600 dark:text-red-400" />
      )}
      <p role="status">{view?.message}</p>
      {going && (
        <Button
          ref={stopRef}
          variant="secondary"
          size="xs"
          icon={ACTION_ICONS.stop}
          onClick={onStop}
        >
          Stop
        </Button>
      )}
    </div>
  );
}
