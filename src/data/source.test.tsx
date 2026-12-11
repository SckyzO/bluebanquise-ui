import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSimulatorSource } from '../sim';
import { DataSourceProvider, useSnapshot } from './source';

const NOW = Date.UTC(2026, 11, 11, 9, 0, 0);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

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
  it('re-renders on a tick only the components whose selection changed', () => {
    hostRenders = 0;
    const { unmount } = render(
      <DataSourceProvider source={createSimulatorSource()}>
        <Clock />
        <HostCount />
      </DataSourceProvider>
    );
    expect(screen.getByText(`now ${NOW}`)).toBeInTheDocument();
    expect(screen.getByText('488 hosts')).toBeInTheDocument();
    const rendersBefore = hostRenders;

    act(() => vi.advanceTimersByTime(1000));
    expect(screen.getByText(`now ${NOW + 1000}`)).toBeInTheDocument();
    expect(hostRenders).toBe(rendersBefore);

    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('throws outside a DataSourceProvider', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => render(<Clock />)).toThrow(/DataSourceProvider/);
    error.mockRestore();
  });
});
