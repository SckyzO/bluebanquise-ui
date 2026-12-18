/**
 * The progress of the steps back to production: one segment per step, the first `done` filled. Not
 * Cosmos's segmented `ProgressBar`, whose segments share a track in proportion to their values: here
 * every step is one equal part (docs/cosmos-ports.md).
 */
export function StepProgress({ done, total }: { done: number; total: number }) {
  return (
    <div
      role="progressbar"
      aria-label="Steps done"
      aria-valuemin={0}
      aria-valuemax={total}
      aria-valuenow={done}
      aria-valuetext={`${done} of ${total}`}
      className="flex w-24 shrink-0 gap-0.5"
    >
      {Array.from({ length: total }, (_, i) => (
        <span
          key={i}
          className={`h-1 flex-1 rounded-full ${i < done ? 'bg-green-500' : 'bg-gray-200 dark:bg-gray-700'}`}
        />
      ))}
    </div>
  );
}
