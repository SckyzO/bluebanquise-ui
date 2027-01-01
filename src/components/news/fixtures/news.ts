// Test helpers: snapshots with news, the counter, and the window that it opens.
import { fireEvent, screen } from '@testing-library/react';
import type { ReadFailure, Snapshot } from '../../../data/model';
import { makeReturn } from '../../../pages/operations/fixtures/back';
import {
  HOUR,
  MINUTE,
  NOW,
  makeAlert,
  makeBoard,
  makeHosts,
  makeSnapshot,
  type BoardParts,
} from '../../../pages/operations/fixtures/ops';

export const VISIT = NOW - 16 * HOUR;
export const AFTER = encodeURIComponent(new Date(VISIT + 1).toISOString());

/** `issues` alerts since the visit, a minute apart, each on a host of its own: c001 has the newest. */
export function newsOf(
  issues: number,
  board: BoardParts = {},
  over: Partial<Snapshot> = {}
): Snapshot {
  const names = Array.from({ length: issues }, (_, i) => `c${String(i + 1).padStart(3, '0')}`);
  return makeSnapshot({
    hosts: [...makeHosts('n[001-040]'), ...names.flatMap((name) => makeHosts(name))],
    alerts: names.map((host, i) =>
      makeAlert({ name: `Alert${i + 1}`, host, since: NOW - (i + 1) * MINUTE })
    ),
    board: makeBoard({ me: { user: 'jdoe', lastVisit: VISIT }, ...board }),
    ...over,
  });
}
/** What others did since the visit: 2 returns, 3 notes, 1 maintenance. */
export const OTHERS: BoardParts = {
  back: [
    makeReturn({ id: 'j-1', hosts: ['n001'], at: NOW - HOUR }),
    makeReturn({ id: 'j-2', hosts: ['n002'], at: NOW - 2 * HOUR }),
  ],
  sinceLastVisit: { notes: 3, maintenances: 1 },
};

export const down = (over: Partial<ReadFailure> = {}): ReadFailure => ({
  kind: 'down',
  message: 'It does not answer.',
  since: NOW - MINUTE,
  count: 2,
  refusedLogin: false,
  ...over,
});
export const withReads = (snapshot: Snapshot, reads: Partial<Snapshot['reads']>): Snapshot => ({
  ...snapshot,
  reads: { ...snapshot.reads, ...reads },
});
export const withOldSlurm = (snapshot: Snapshot): Snapshot => ({
  ...snapshot,
  sources: {
    ...snapshot.sources,
    slurm: { ...snapshot.sources.slurm, asOf: NOW - HOUR },
  },
});

const COUNTER = /^\d[\d\u00a0]* new$|^News not known$/;
export const queryCounter = () => screen.queryByRole('button', { name: COUNTER });
export const newsCounter = () => screen.getByRole('button', { name: COUNTER });
const TITLE = /^New (since|in the last 24 hours)/;
export const queryNews = () => screen.queryByRole('dialog', { name: TITLE });
/** The window, opened by a click when it is not. */
export function newsWindow(): HTMLElement {
  if (queryNews() === null) fireEvent.click(newsCounter());
  return screen.getByRole('dialog', { name: TITLE });
}
