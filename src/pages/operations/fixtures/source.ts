// Test helper of the Now tab's hooks and components: a source that gives the snapshots a test
// publishes, and the providers they read, the role and the Times zone in UTC.
import { createElement, type ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { vi } from 'vitest';
import { DEFAULT_PREFERENCES } from '../../../app/preferences';
import { PreferencesContext } from '../../../app/preferencesContext';
import { RoleContext, roleValue, type Role } from '../../../app/role';
import { CAN_ALL, CAN_NOTHING } from '../../../data/fixtures/can';
import type { ReadState, Snapshot } from '../../../data/model';
import { DataSourceProvider, type Can, type DataSource } from '../../../data/source';
import { DEFAULT_APPEARANCE } from '../../../app/appearance';
import { makeBoard } from './ops';

/**
 * A source that holds one snapshot until the test publishes the next, and spies on what the Now
 * tab calls: `hostDetail` (null unless `details` has it), `watchHosts` and `store.reportFirstSeen`.
 */
export function fakeSource(first: Snapshot, details: DataSource['hostDetail'] = () => null) {
  let snapshot = first;
  const listeners = new Set<() => void>();
  const reportFirstSeen = vi.fn<DataSource['store']['reportFirstSeen']>(() => Promise.resolve());
  const hostDetail = vi.fn<DataSource['hostDetail']>(details);
  const unwatch = vi.fn();
  const watchHosts = vi.fn<DataSource['watchHosts']>(() => unwatch);
  const source = {
    can: CAN_ALL,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => snapshot,
    hostDetail,
    watchHosts,
    tailConsole: () => () => {},
    queryPlanRunner: () => Promise.resolve({ running: true, fault: null }),
    store: { reportFirstSeen },
  } as unknown as DataSource;
  return {
    source,
    reportFirstSeen,
    hostDetail,
    watchHosts,
    unwatch,
    publish(next: Snapshot) {
      snapshot = next;
      for (const listener of listeners) listener();
    },
  };
}

/** The board of a store that has never answered. */
export const BOARD_UNREAD: ReadState = { asOf: null, failure: null };

/**
 * `real` as a source with no action, held at its snapshot, whose board's read went as `board`
 * says: with no answer ever, the board is empty.
 */
export function storeSource(
  real: DataSource,
  board: ReadState = BOARD_UNREAD,
  can: Can = CAN_NOTHING
): DataSource {
  const first = real.getSnapshot();
  const snapshot: Snapshot = {
    ...first,
    reads: { ...first.reads, board },
    board: board.asOf === null ? makeBoard() : first.board,
  };
  return { ...real, can, getSnapshot: () => snapshot };
}

const UTC = {
  preferences: { ...DEFAULT_PREFERENCES, times: 'utc' as const },
  setPreference: () => {},
  appearance: DEFAULT_APPEARANCE,
  setAppearance: () => {},
};

/**
 * The providers of a Now component: the source, the role, times in UTC, a router for links, at
 * `url`.
 */
export function nowWrapper(source: DataSource, role: Role = 'operator', url = '/', user = 'jdoe') {
  return function Wrapper({ children }: { children: ReactNode }) {
    return createElement(
      DataSourceProvider,
      { source },
      createElement(
        RoleContext,
        { value: roleValue({ user, role }, source.can, () => {}) },
        createElement(
          PreferencesContext,
          { value: UTC },
          createElement(MemoryRouter, { initialEntries: [url] }, children)
        )
      )
    );
  };
}
