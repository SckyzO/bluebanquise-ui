import { act, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { CAN_ALL } from './fixtures/can';
import type { Snapshot } from './model';
import { NO_PART } from './normalize/parts';
import { DataSourceProvider, useSnapshot, type DataSource } from './source';

// Only the fields these tests read: a snapshot is a large object.
const snap = (now: number, hosts: number) =>
  ({ now, hosts: Array.from({ length: hosts }, () => ({})) }) as unknown as Snapshot;

// These tests run no action.
const unused = (): never => {
  throw new Error('No action in this test');
};

// A DataSource whose snapshot the test changes by hand.
function fakeSource(first: Snapshot) {
  const listeners = new Set<() => void>();
  let snapshot = first;
  const source: DataSource = {
    can: CAN_ALL,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => snapshot,
    hostDetail: () => null,
    watchHosts: () => () => {},
    tailConsole: () => () => {},
    queryLogs: () => Promise.resolve([]),
    countLogs: () => Promise.resolve({ error: 0, warning: 0, info: 0 }),
    tailLogs: () => () => {},
    queryLogUnits: () => Promise.resolve([]),
    refreshMs: () => 5000,
    queryRange: () => Promise.resolve({ name: '', points: [] }),
    queryGpuRange: () => Promise.resolve([]),
    queryGpus: () => Promise.resolve([]),
    rules: { subscribe: () => () => {}, get: () => NO_PART, refresh: () => {} },
    queryCovered: () => Promise.resolve(new Set()),
    queryTrial: () => Promise.resolve({ label: null, values: new Map() }),
    queryTrialPast: () => Promise.resolve({ points: [], failed: new Map() }),
    queryAlertsDay: () => Promise.resolve([]),
    queryServicesDay: () => Promise.resolve({ end: 0, up: new Map() }),
    queryStorageUsed: () => Promise.reject(new Error('unused')),
    queryStorageFree: () => Promise.reject(new Error('unused')),
    act: {
      ack: unused,
      maintStart: unused,
      maintStop: unused,
      probe: unused,
      drain: unused,
      resume: unused,
      power: unused,
      silence: unused,
      expireSilence: unused,
    },
    queryJournal: () => Promise.resolve({ entries: [], total: 0, authors: [] }),
    queryThread: () => Promise.resolve({ entries: [], more: false }),
    queryPlanRunner: () => Promise.resolve({ running: true, fault: null }),
    queryProbeGroups: () => Promise.resolve([]),
    queryProbeScripts: () => Promise.resolve({ test: false, scripts: [] }),
    testProbe: () => Promise.reject(new Error('Not tested here')),
    setTimeZone: () => {},
    store: {
      addNote: unused,
      recordAction: unused,
      claim: unused,
      release: unused,
      markRead: unused,
      reportFirstSeen: unused,
      addLogbookEntry: unused,
      removeText: unused,
      plan: unused,
      cancelPlan: unused,
      endPlan: unused,
      startPlan: unused,
      linkSilence: unused,
    },
  };
  const publish = (next: Snapshot) => {
    snapshot = next;
    for (const listener of listeners) listener();
  };
  return { source, publish, listeners };
}

function Clock() {
  const now = useSnapshot((s) => s.now);
  return <p>now {now}</p>;
}

let hostRenders = 0;
function HostCount() {
  hostRenders++;
  const count = useSnapshot((s) => s.hosts.length);
  return <p>{count} hosts</p>;
}

describe('useSnapshot', () => {
  it('re-renders on a new snapshot only the components whose selection changed', () => {
    hostRenders = 0;
    const { source, publish, listeners } = fakeSource(snap(1000, 488));
    const { unmount } = render(
      <DataSourceProvider source={source}>
        <Clock />
        <HostCount />
      </DataSourceProvider>
    );
    expect(screen.getByText('now 1000')).toBeInTheDocument();
    expect(screen.getByText('488 hosts')).toBeInTheDocument();
    const rendersBefore = hostRenders;

    act(() => publish(snap(2000, 488)));
    expect(screen.getByText('now 2000')).toBeInTheDocument();
    expect(hostRenders).toBe(rendersBefore);

    act(() => publish(snap(3000, 487)));
    expect(screen.getByText('487 hosts')).toBeInTheDocument();
    expect(hostRenders).toBe(rendersBefore + 1);

    unmount();
    expect(listeners.size).toBe(0);
  });

  it('throws outside a DataSourceProvider', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => render(<Clock />)).toThrow(/DataSourceProvider/);
    error.mockRestore();
  });
});
