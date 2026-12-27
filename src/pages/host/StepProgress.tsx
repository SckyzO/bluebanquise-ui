import { ProgressBar } from '@sckyzo/cosmos-react';

/** The progress of the steps back to production: one part per step, the first `done` filled. */
export function StepProgress({ done, total }: { done: number; total: number }) {
  return (
    <ProgressBar
      aria-label="Steps done"
      steps={total}
      value={done}
      size="xs"
      intent="success"
      className="w-24 shrink-0"
    />
  );
}
