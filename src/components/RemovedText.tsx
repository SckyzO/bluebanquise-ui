import type { ReactNode } from 'react';
import type { Removed } from '../data/model';

/** What stands in place of a text that was removed: who, `when`, and why, which a viewer is not told. */
export function RemovedText({ removed, when }: { removed: Removed; when: ReactNode }) {
  return (
    <span className="text-(--color-text-secondary) italic">
      Text removed by {removed.by}, {when}
      {removed.reason !== null && `: ${removed.reason}`}
    </span>
  );
}
