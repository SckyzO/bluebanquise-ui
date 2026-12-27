// The next step under the section links: out of production, the step to do next and how far the
// way back has gone, with a link to the card that holds the steps. While a run has a view, its line
// takes the place of all that. The page puts it under the row, on every section the card is not on.
import { Badge } from '@sckyzo/cosmos-react';
import { StepMark } from '../../components/StepMark';
import { RunLine } from './RunLine';
import { nextStep, stepsDone, type ProductionStep } from './production';
import { StepProgress } from './StepProgress';
import { STEP_TITLES } from './stepWords';
import { SectionLink } from './SectionLink';
import type { RunView } from './useStepRun';

// The line's frame: the amber of the mockup while a step is next, the run's tone while it has a
// view. Cosmos's tinted Card is lighter than the mockup's line in a dark theme (docs/cosmos-ports.md,
// "Kept by choice").
const FRAME = {
  next: 'border-amber-200 bg-amber-50 dark:border-amber-500/25 dark:bg-[#140f05]',
  going: 'border-blue-200 bg-blue-50 dark:border-blue-500/20 dark:bg-blue-500/10',
  done: 'border-green-200 bg-green-50 dark:border-green-500/20 dark:bg-green-500/10',
  stopped: 'border-red-200 bg-red-50 dark:border-red-500/20 dark:bg-red-500/10',
};

/**
 * Shown while the host is `out` of production, or while the run has a `view`; hidden otherwise.
 * Its link opens the Overview at the card.
 * It holds the page's live region for the run whenever it shows: the same node from the step to
 * the run, so the first message is read.
 */
export function NextLine({
  steps,
  out,
  view,
  onStop,
}: {
  steps: ProductionStep[];
  out: boolean;
  view: RunView | null;
  onStop(): void;
}) {
  if (!out && view === null) return null;
  const done = stepsDone(steps);
  const next = nextStep(steps);
  const frame = view === null ? 'next' : view.going ? 'going' : view.done ? 'done' : 'stopped';
  return (
    <div
      data-next-line=""
      className={`flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border px-3.5 py-1 ${FRAME[frame]}`}
    >
      {view === null && (
        <>
          <span className="text-xs font-semibold tracking-wide text-amber-700 uppercase dark:text-amber-400">
            Next
          </span>
          {next !== undefined && (
            <>
              <StepMark tone="next">{steps.indexOf(next) + 1}</StepMark>
              <span className="text-sm font-medium">
                <span className="sr-only">{`Step ${steps.indexOf(next) + 1}: `}</span>
                {STEP_TITLES[next.id]}
              </span>
            </>
          )}
          <StepProgress done={done} total={steps.length} />
          <Badge>{`${done} of ${steps.length} done`}</Badge>
          <span className="ms-auto">
            <SectionLink section="overview" hash="back-to-production">
              Back to production on Overview
            </SectionLink>
          </span>
        </>
      )}
      <RunLine view={view} onStop={onStop} />
    </div>
  );
}
