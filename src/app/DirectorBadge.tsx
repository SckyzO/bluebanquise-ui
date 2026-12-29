import { Badge, Tooltip } from '@sckyzo/cosmos-react';
import type { Ref } from 'react';

/**
 * Says that the cluster is simulated, and shows or hides the Director. As high as a finger needs on
 * a phone, which the top bar has room for.
 */
export function DirectorBadge({
  ref,
  shown,
  onToggle,
}: {
  ref: Ref<HTMLButtonElement>;
  shown: boolean;
  onToggle: () => void;
}) {
  return (
    <Tooltip
      position="bottom"
      content={shown ? 'Hide the Director' : 'Show the Director'}
      shortcut={['Shift', 'D']}
    >
      <button
        ref={ref}
        type="button"
        aria-expanded={shown}
        onClick={onToggle}
        className="group focus-visible:focus-indicator flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-lg"
      >
        <Badge
          intent="warning"
          appearance="outline"
          className="group-hover:bg-warning-50 dark:group-hover:bg-warning-500/10"
        >
          {/* The whole of it leaves the search no room on a phone. */}
          <span className="sm:hidden">Demo </span>
          <span className="max-sm:sr-only">Simulated cluster</span>
        </Badge>
      </button>
    </Tooltip>
  );
}
