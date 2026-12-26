import { act, render, renderHook } from '@testing-library/react';
import { useEffect, type ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { ConsoleRead } from './model';
import { DataSourceProvider, type DataSource } from './source';
import { useConsole } from './useConsole';

const read = (text: string): ConsoleRead => ({
  lines: [{ id: 0, text, tone: null }],
  asOf: 1000,
  failure: null,
});

/** A source that says of a console what the test tells it to, and how each one was stopped. */
function setup(host: string) {
  const tails = new Map<string, (read: ConsoleRead) => void>();
  const stopped = vi.fn();
  const source = {
    tailConsole(name: string, onChange: (read: ConsoleRead) => void) {
      tails.set(name, onChange);
      return () => {
        tails.delete(name);
        stopped(name);
      };
    },
  } as unknown as DataSource;
  const wrapper = ({ children }: { children: ReactNode }) => (
    <DataSourceProvider source={source}>{children}</DataSourceProvider>
  );
  const view = renderHook((name: string) => useConsole(name), { wrapper, initialProps: host });
  const say = (name: string, text: string) => act(() => tails.get(name)!(read(text)));
  return { ...view, tails, stopped, say };
}

describe('useConsole', () => {
  it('gives what the source says of the host, null before', () => {
    const { result, say } = setup('c001');
    expect(result.current).toBeNull();
    say('c001', 'login: ');
    expect(result.current).toEqual(read('login: '));
    say('c001', 'login: root');
    expect(result.current).toEqual(read('login: root'));
  });

  it('follows the next host alone, and never gives it the lines of the previous one', () => {
    const { result, rerender, tails, stopped, say } = setup('c001');
    say('c001', 'c001 login: ');
    rerender('c002');
    expect(result.current).toBeNull();
    expect(stopped.mock.calls).toEqual([['c001']]);
    expect([...tails.keys()]).toEqual(['c002']);
    say('c002', 'c002 login: ');
    expect(result.current).toEqual(read('c002 login: '));
  });

  it('asks before anything paints, so that a source that answers at once shows no wait', () => {
    const steps: string[] = [];
    const source = {
      tailConsole: () => {
        steps.push('asked');
        return () => {};
      },
    } as unknown as DataSource;
    // A passive effect runs once the browser may have painted, the first sibling's first.
    function Painted() {
      useEffect(() => void steps.push('painted'), []);
      return null;
    }
    function Follower() {
      useConsole('c017');
      return null;
    }
    render(
      <DataSourceProvider source={source}>
        <Painted />
        <Follower />
      </DataSourceProvider>
    );
    expect(steps).toEqual(['asked', 'painted']);
  });

  it('stops when the component goes', () => {
    const { unmount, tails, stopped } = setup('c001');
    unmount();
    expect(stopped.mock.calls).toEqual([['c001']]);
    expect(tails.size).toBe(0);
  });
});
