import { Button, Card, Toggle } from '@sckyzo/cosmos-react';
import {
  Check,
  ChevronDown,
  Circle,
  CircleDot,
  CirclePause,
  CirclePlay,
  Clapperboard,
  RotateCcw,
  SkipBack,
  SkipForward,
  Snowflake,
  Unplug,
  X,
} from 'lucide-react';
import { useId, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { IconTip } from '../components/IconTip';
import type { Director as DirectorModel, DirectorState } from '../sim/director';
import type { Scenario } from '../sim/scenarios';
import { useDirectorState } from './directorContext';

// Bottom-right, as a presenter's card: small enough to leave the page readable behind it.
const FLOAT = 'fixed right-4 bottom-4 z-40';

const SIZES: readonly { size: DirectorState['size']; label: string }[] = [
  { size: 'small', label: 'Small' },
  { size: 'medium', label: 'Medium' },
  { size: 'large', label: 'Large' },
];

/**
 * The steps of the scenario, the one that runs in the middle of the list: a low screen shows a few of
 * them at a time.
 */
function Steps({ scenario, step }: { scenario: Scenario; step: number }) {
  const list = useRef<HTMLOListElement>(null);
  useLayoutEffect(() => {
    const el = list.current;
    if (el === null) return;
    const current = el.children.item(step);
    if (current === null) {
      el.scrollTop = 0;
      return;
    }
    const box = el.getBoundingClientRect();
    const row = current.getBoundingClientRect();
    el.scrollTop += row.top + row.height / 2 - (box.top + box.height / 2);
  }, [scenario, step]);
  return (
    // As tall as the rest of the card leaves on a low screen: a panel taller than the screen would
    // have its Close button out of it.
    <ol
      ref={list}
      aria-label="Steps"
      className="flex max-h-[clamp(6rem,100dvh-34rem,14rem)] flex-col gap-1 overflow-y-auto"
    >
      {scenario.steps.map((s, i) => (
        <li
          key={s.label}
          aria-current={i === step ? 'step' : undefined}
          className={`flex items-start gap-2 rounded-md px-2 py-1 text-sm ${
            i === step ? 'bg-(--color-bg-base) font-medium' : ''
          }`}
        >
          {i < step ? (
            <Check
              className="mt-0.5 size-4 shrink-0 text-(--color-text-secondary)"
              aria-label="Done"
            />
          ) : i === step ? (
            <CircleDot className="mt-0.5 size-4 shrink-0" aria-label="Current" />
          ) : (
            <Circle className="mt-0.5 size-4 shrink-0" aria-hidden />
          )}
          <span>
            <span className="font-mono text-xs text-(--color-text-secondary)">{i + 1}</span>{' '}
            {s.label}
          </span>
        </li>
      ))}
    </ol>
  );
}

/**
 * The presenter's panel: pick a scenario, then run it step by step or on autoplay. A compact card
 * that can shrink to a pill ("Step 3/8: Next"), so the audience watches the cluster react.
 */
export function Director({
  director,
  collapsed,
  onCollapse,
  onClose,
  badge,
}: {
  director: DirectorModel;
  collapsed: boolean;
  onCollapse: (collapsed: boolean) => void;
  onClose: () => void;
  /** The button that opens the Director: it takes the focus when what had it is gone. */
  badge: RefObject<HTMLElement | null>;
}) {
  // Closed with the focus inside, the Director gives it back to what had it before. A layout effect:
  // its cleanup runs while the button that closes the card is still in the page.
  useLayoutEffect(() => {
    const before = document.activeElement;
    return () => {
      if (!document.activeElement?.closest('[data-director]')) return;
      if (before instanceof HTMLElement && before !== document.body) before.focus();
      // Gone or disabled since, it did not take the focus. The badge is the one of now: the top bar
      // is drawn again when the reader changes the width of the page.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      if (document.activeElement?.closest('[data-director]')) badge.current?.focus();
    };
  }, [badge]);

  const { size, scenario, step, auto, follow, frozen, prometheusDown } = useDirectorState(director);
  const last = scenario === null ? -1 : scenario.steps.length - 1;
  const done = scenario === null || step >= last;
  const lost = useId();
  const sizes = useId();

  // Making the large cluster stops the page: it waits for the frame that says so to be drawn, and a
  // task after it, since the frame itself would come too soon. The buttons stay enabled, or the one
  // pressed would lose the focus; a press meanwhile does nothing.
  const [making, setMaking] = useState(false);
  function resize(to: DirectorState['size']) {
    if (making || to === size) return;
    setMaking(true);
    requestAnimationFrame(() => {
      setTimeout(() => {
        director.setSize(to);
        setMaking(false);
      });
    });
  }

  // The last step disables Next step (and Autoplay, when it was the one running), with the focus on
  // it: the focus goes to Reset cluster, or to the button that opens the card when it is a pill.
  const reset = useRef<HTMLButtonElement>(null);
  const expand = useRef<HTMLButtonElement>(null);
  // Autoplay keeps running on the last step and stops a moment later: only then does its button
  // disable itself.
  const over = done && !auto;
  const wasOver = useRef(over);
  // Going back before the first step disables Previous step the same way: the focus goes to Start.
  const next = useRef<HTMLButtonElement>(null);
  const wasStep = useRef(step);
  // A layout effect, before the parts of the page that the step removes look for a place for it.
  useLayoutEffect(() => {
    const focused = document.activeElement;
    const nowhere =
      focused === document.body || (focused instanceof HTMLButtonElement && focused.disabled);
    if (nowhere && over && !wasOver.current) (collapsed ? expand : reset).current?.focus();
    if (nowhere && step < 0 && wasStep.current >= 0) next.current?.focus();
    wasOver.current = over;
    wasStep.current = step;
  }, [over, step, collapsed]);

  // Shrinking and opening again each remove the button pressed: the one that undoes it takes the focus.
  const collapse = useRef<HTMLButtonElement>(null);
  const wasCollapsed = useRef(collapsed);
  useLayoutEffect(() => {
    if (collapsed === wasCollapsed.current) return;
    wasCollapsed.current = collapsed;
    if (document.activeElement === document.body) (collapsed ? expand : collapse).current?.focus();
  }, [collapsed]);

  if (collapsed) {
    return (
      <div
        role="group"
        aria-label="Director controls"
        data-keep-focus
        data-director
        className={`${FLOAT} flex gap-1.5`}
      >
        {scenario !== null && (
          <>
            <IconTip content="Previous step: what was done by hand is lost">
              <Button
                variant="secondary"
                icon={SkipBack}
                disabled={step < 0}
                onClick={() => director.previous()}
                aria-label="Previous step: what was done by hand is lost"
              />
            </IconTip>
            <Button
              ref={next}
              icon={SkipForward}
              disabled={done}
              onClick={() => director.next()}
              aria-label={`Step ${step + 1}/${last + 1}: Next step`}
            >
              Step {step + 1}/{last + 1}: Next
            </Button>
          </>
        )}
        <IconTip content="Expand the Director">
          <Button
            ref={expand}
            variant="secondary"
            icon={Clapperboard}
            aria-label="Expand the Director"
            onClick={() => onCollapse(false)}
          >
            {scenario === null ? 'Director' : undefined}
          </Button>
        </IconTip>
      </div>
    );
  }

  return (
    <section
      aria-label="Director"
      data-keep-focus
      data-director
      className={`${FLOAT} w-[380px] max-w-[calc(100vw-2rem)]`}
      onKeyDown={(e) => e.key === 'Escape' && onClose()}
    >
      <Card padding="none" className="shadow-2xl">
        <Card.Header>
          <div className="flex w-full items-center gap-2">
            <Clapperboard className="size-4 shrink-0" aria-hidden />
            <h2 className="flex-1 text-base font-semibold">Director</h2>
            <span className="text-xs text-(--color-text-secondary)">Presenter only</span>
            <IconTip content="Collapse the Director">
              <Button
                ref={collapse}
                variant="ghost"
                size="sm"
                icon={ChevronDown}
                aria-label="Collapse the Director"
                onClick={() => onCollapse(true)}
              />
            </IconTip>
            <IconTip content="Close">
              <Button variant="ghost" size="sm" icon={X} aria-label="Close" onClick={onClose} />
            </IconTip>
          </div>
        </Card.Header>
        <Card.Body>
          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-1.5 border-b border-(--color-border) pb-3">
              <div role="group" aria-label="Cluster" className="flex flex-wrap gap-2">
                {SIZES.map((s) => (
                  <Button
                    key={s.size}
                    size="sm"
                    variant={size === s.size ? 'soft' : 'secondary'}
                    aria-pressed={size === s.size}
                    aria-describedby={sizes}
                    onClick={() => resize(s.size)}
                  >
                    {s.label}
                  </Button>
                ))}
              </div>
              <div>
                <p id={sizes} className="text-xs text-(--color-text-secondary)">
                  Small has 20 hosts, Medium 488, Large 10,000. Large stops the page for about 2
                  seconds. What you did by hand is lost.
                </p>
                <p role="status" className="text-sm">
                  {making && 'Making the cluster…'}
                </p>
              </div>
            </div>
            <div role="group" aria-label="Scenario" className="flex flex-wrap gap-2">
              {director.scenarios.map((s) => (
                <Button
                  key={s.id}
                  size="sm"
                  variant={scenario?.id === s.id ? 'soft' : 'secondary'}
                  aria-pressed={scenario?.id === s.id}
                  disabled={size !== 'medium'}
                  onClick={() => director.select(s.id)}
                >
                  {s.title}
                </Button>
              ))}
            </div>
            {size !== 'medium' ? (
              <p className="text-sm text-(--color-text-secondary)">
                The scenarios play on the medium cluster.
              </p>
            ) : scenario === null ? (
              <p className="text-sm text-(--color-text-secondary)">
                Pick a scenario. Next step: the button, → or Page Down (a presenter remote).
                Previous step: ← or Page Up.
              </p>
            ) : (
              <Steps scenario={scenario} step={step} />
            )}
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="secondary"
                icon={SkipBack}
                disabled={step < 0}
                aria-describedby={lost}
                onClick={() => director.previous()}
              >
                Previous step
              </Button>
              <Button
                ref={next}
                size="sm"
                icon={SkipForward}
                disabled={done}
                onClick={() => director.next()}
              >
                {step < 0 ? 'Start' : 'Next step'}
              </Button>
              <Button
                size="sm"
                variant="secondary"
                icon={auto ? CirclePause : CirclePlay}
                disabled={scenario === null || (done && !auto)}
                onClick={() => director.autoplay(!auto)}
              >
                {auto ? 'Pause' : 'Autoplay'}
              </Button>
            </div>
            <p id={lost} className="text-xs text-(--color-text-secondary)">
              Previous step: what you did by hand is lost.
            </p>
            <div className="flex flex-col gap-3 border-t border-(--color-border) pt-3">
              <Toggle
                label="Follow"
                description="Open the page of each step"
                checked={follow}
                onChange={(on) => director.setFollow(on)}
              />
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  icon={Snowflake}
                  aria-pressed={frozen}
                  onClick={() => director.freezeOperation(!frozen)}
                >
                  {frozen ? 'Unfreeze Operation' : 'Freeze Operation data'}
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  icon={Unplug}
                  aria-pressed={prometheusDown}
                  onClick={() => director.stopPrometheus(!prometheusDown)}
                >
                  {prometheusDown ? 'Start Prometheus' : 'Stop Prometheus'}
                </Button>
                <Button
                  ref={reset}
                  size="sm"
                  variant="secondary"
                  icon={RotateCcw}
                  onClick={() => director.reset()}
                >
                  Reset cluster
                </Button>
              </div>
            </div>
          </div>
        </Card.Body>
      </Card>
    </section>
  );
}
