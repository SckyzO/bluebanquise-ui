import type { StaleBadgeLabels } from '@sckyzo/cosmos-react';

/** How a stale source reads on the Overview tiles and on the host's State card. */
export const STALE_LABELS: Partial<StaleBadgeLabels> = {
  stale: (since) => <>Stale, updated {since}</>,
};
