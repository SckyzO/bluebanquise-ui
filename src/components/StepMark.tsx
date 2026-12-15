import type { ReactNode } from 'react';

/** What a mark says: a step done, the next one, a failure, a step to come, or an idea. */
export type StepMarkTone = 'done' | 'next' | 'failed' | 'todo' | 'idea';

// The colors of Cosmos's Badge intents, as a ring: green for done, the accent filled for the next
// step, red for a failure, the plain border for the rest. An idea is dashed: it is not a step.
const TONE: Record<StepMarkTone, string> = {
  done: 'border-green-600 bg-green-100 text-green-700 dark:border-green-400 dark:bg-green-500/15 dark:text-green-400',
  next: 'border-brand-500 bg-brand-500 text-white',
  failed: 'border-red-600 text-red-700 dark:border-red-400 dark:text-red-400',
  todo: 'border-gray-300 text-(--color-text-secondary) dark:border-gray-600',
  idea: 'border-dashed border-gray-300 text-(--color-text-secondary) dark:border-gray-600',
};

/**
 * The mark of a step in a checklist: a 24 px circle with its number, a tick, a spinner or an icon.
 * Hidden from a screen reader unless it has a `label`: the row's text says the state. Cosmos's
 * `Stepper` draws a line of steps done in order, and `StackedList`'s `rank` a bare number; a
 * candidate for Cosmos (docs/cosmos-ports.md).
 */
export function StepMark({
  tone,
  label,
  children,
}: {
  tone: StepMarkTone;
  /** Names the mark, for a row whose text does not say its state. */
  label?: string;
  children: ReactNode;
}) {
  return (
    <span
      role={label === undefined ? undefined : 'img'}
      aria-label={label}
      aria-hidden={label === undefined ? true : undefined}
      className={`inline-grid size-6 shrink-0 place-items-center rounded-full border-[1.5px] text-xs font-semibold tabular-nums ${TONE[tone]}`}
    >
      {children}
    </span>
  );
}
