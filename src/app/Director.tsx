import { Button, Drawer, Toggle } from '@sckyzo/cosmos-react';
import {
  Check,
  Circle,
  CircleDot,
  CirclePause,
  CirclePlay,
  Clapperboard,
  RotateCcw,
  SkipForward,
  Snowflake,
} from 'lucide-react';
import { useDirectorState } from './directorContext';
import { nextStep } from './nextStep';
import type { Director as DirectorModel } from '../sim/director';

/**
 * The presenter's panel: pick a scenario, then run it step by step or on autoplay. It does not
 * hide the page (no backdrop), so the audience watches the cluster react.
 */
export function Director({
  director,
  open,
  onClose,
}: {
  director: DirectorModel;
  open: boolean;
  onClose: () => void;
}) {
  const { scenario, step, auto, follow, frozen } = useDirectorState(director);
  const last = scenario === null ? -1 : scenario.steps.length - 1;
  // Under the topbar, so the bell, the role menu and the palette stay in reach while it is open.
  return (
    <Drawer
      open={open}
      onClose={onClose}
      size="md"
      withBackdrop={false}
      ariaLabel="Director"
      className="top-18!"
    >
      <Drawer.Header
        title="Director"
        icon={Clapperboard}
        description="Presenter only"
        onClose={onClose}
      />
      <Drawer.Body>
        <div className="flex flex-col gap-4">
          <div role="group" aria-label="Scenario" className="flex flex-col gap-2">
            {director.scenarios.map((s) => (
              <Button
                key={s.id}
                size="sm"
                variant={scenario?.id === s.id ? 'soft' : 'secondary'}
                aria-pressed={scenario?.id === s.id}
                onClick={() => director.select(s.id)}
              >
                {s.title}
              </Button>
            ))}
          </div>
          <div className="flex gap-2">
            <Button
              icon={SkipForward}
              disabled={scenario === null || step >= last}
              onClick={() => nextStep(director)}
            >
              {step < 0 ? 'Start' : 'Next step'}
            </Button>
            <Button
              variant="secondary"
              icon={auto ? CirclePause : CirclePlay}
              disabled={scenario === null || (step >= last && !auto)}
              onClick={() => director.autoplay(!auto)}
            >
              {auto ? 'Pause' : 'Autoplay'}
            </Button>
          </div>
          {scenario === null ? (
            <p className="text-sm text-(--color-text-secondary)">
              Pick a scenario. Next step: the button, → or Page Down (a presenter remote).
            </p>
          ) : (
            <>
              <p className="text-sm text-(--color-text-secondary)">{scenario.desc}</p>
              <ol aria-label="Steps" className="flex flex-col gap-1.5">
                {scenario.steps.map((s, i) => (
                  <li
                    key={s.label}
                    aria-current={i === step ? 'step' : undefined}
                    className={`flex items-start gap-2 rounded-md px-2 py-1.5 text-sm ${
                      i === step ? 'bg-(--color-bg-subtle) font-medium' : ''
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
                      <span className="font-mono text-xs text-(--color-text-secondary)">
                        {i + 1}
                      </span>{' '}
                      {s.label}
                    </span>
                  </li>
                ))}
              </ol>
            </>
          )}
          <div className="flex flex-col gap-3 border-t border-(--color-border) pt-4">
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
                icon={RotateCcw}
                onClick={() => director.reset()}
              >
                Reset cluster
              </Button>
            </div>
          </div>
        </div>
      </Drawer.Body>
    </Drawer>
  );
}
