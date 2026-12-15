// The run's line, at the end of the Needs attention band's heading line (spec sections 4 and 13):
// its progress, then its last status, in the band's one live region, with Stop while it goes. The
// region stays on the page, empty, while the band shows with no run: a screen reader reads a
// message put in a region it already knows, and may skip one that comes with its region.
import { Button, Spinner } from '@sckyzo/cosmos-react';
import { useCallback, useEffect, useRef } from 'react';
import { focusHeading, focusIsLost } from '../../app/focus';
import type { RunView } from './useStepRun';

/** The band's link, what else its status holds, else the band's heading. */
function focusBand(line: HTMLElement) {
  const status = line.closest<HTMLElement>('[data-band-status]');
  const link = [
    ...(status?.querySelectorAll<HTMLElement>('a[href], button:not(:disabled)') ?? []),
  ].find((el) => !line.contains(el));
  if (link !== undefined) link.focus();
  else focusHeading(line.closest('section')?.querySelector<HTMLElement>('h2'));
}

export function RunLine({ view, onStop }: { view: RunView | null; onStop(): void }) {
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

  return (
    <div ref={line} className="flex flex-wrap items-center gap-2">
      {going && (
        // The line says it: the spinner's own status would say "Loading" a second time.
        <div aria-hidden="true">
          <Spinner size="sm" />
        </div>
      )}
      <p role="status" className="text-sm">
        {view?.message}
      </p>
      {going && (
        <Button ref={stopRef} variant="secondary" size="sm" onClick={onStop}>
          Stop
        </Button>
      )}
    </div>
  );
}
