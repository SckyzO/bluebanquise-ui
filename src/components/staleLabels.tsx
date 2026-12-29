import type { StaleBadgeLabels } from '@sckyzo/cosmos-react';

/** How a stale source reads in the stale notices. */
export const STALE_LABELS: Partial<StaleBadgeLabels> = {
  stale: (since) => <>Stale, updated {since}</>,
};
