// A source whose ticks a test gives by hand, to see what a tick draws again.
import type { Snapshot } from './data/model';
import type { DataSource } from './data/source';

/**
 * `source` with its snapshots under the test's hand: `tick` publishes the next one, a second later,
 * every object of the lists new as the simulator's tick makes them, and `change` applied to it.
 */
export function handTicked(source: DataSource): {
  source: DataSource;
  tick: (change?: (s: Snapshot) => Snapshot) => void;
} {
  const listeners = new Set<() => void>();
  let snapshot = source.getSnapshot();
  return {
    source: {
      ...source,
      subscribe: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      getSnapshot: () => snapshot,
    },
    tick: (change = (s) => s) => {
      snapshot = change({ ...structuredClone(snapshot), now: snapshot.now + 1000 });
      for (const listener of listeners) listener();
    },
  };
}
