import type { ReactNode } from 'react';
import { gpuColor } from './gpus';

/** The square of a GPU's colour, before its name: in the table, the charts' legends and the Overview card. */
export function GpuSquare({ index }: { index: number }) {
  return (
    <span
      aria-hidden="true"
      className="size-2.5 shrink-0 rounded-[3px]"
      style={{ backgroundColor: gpuColor(index) }}
    />
  );
}

const TONES = {
  warning: 'text-amber-700 dark:text-amber-400',
  danger: 'text-red-700 dark:text-red-400',
} as const;

/**
 * A GPU's value in a colour: amber past its threshold, as the Metrics charts write one, red for a
 * GPU with an Xid. `data-intent` says which; with none, the value is written plainly.
 */
export function Toned({
  intent,
  children,
}: {
  intent: keyof typeof TONES | undefined;
  children: ReactNode;
}) {
  return (
    <span data-intent={intent} className={intent === undefined ? undefined : TONES[intent]}>
      {children}
    </span>
  );
}
