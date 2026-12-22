import { Tooltip } from '@sckyzo/cosmos-react';

/**
 * An on-fail command on one line, struck through when it lost; its full text in a tooltip, on hover
 * and on keyboard focus.
 */
export function Command({ command, lost }: { command: string; lost: boolean }) {
  return (
    <span className="max-w-75 min-w-0">
      <Tooltip
        block
        maxWidth="max-w-[min(40rem,90vw)]"
        content={<span className="font-mono wrap-anywhere">{command}</span>}
      >
        <span
          tabIndex={0}
          className={`focus-visible:focus-indicator block cursor-help truncate rounded-md border border-(--color-border) bg-gray-50 px-2 py-0.5 font-mono text-xs dark:bg-black/20 ${
            lost
              ? 'line-through'
              : 'text-(--color-text-primary) underline decoration-dotted underline-offset-3'
          }`}
        >
          {command}
        </span>
      </Tooltip>
    </span>
  );
}
