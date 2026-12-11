// Where the screens read their data: a DataSource, given by a provider and read through hooks.
// The screens never know which implementation feeds them.
import {
  createContext,
  createElement,
  useContext,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import type { HostDetail, Snapshot } from './model';

/** The actions the screens can run; each pack brings its own with its simulation. */
export type Actions = Record<string, never>;

export interface DataSource {
  /** Calls `listener` after each change of the snapshot; gives back the unsubscribe function. */
  subscribe(listener: () => void): () => void;
  /** The current snapshot: the same object until the next change, a new one after it. */
  getSnapshot(): Snapshot;
  /** null for a host the inventory does not have. */
  hostDetail(name: string): HostDetail | null;
  act: Actions;
}

const SourceContext = createContext<DataSource | null>(null);

export function DataSourceProvider({
  source,
  children,
}: {
  source: DataSource;
  children?: ReactNode;
}) {
  return createElement(SourceContext, { value: source }, children);
}

// getSnapshot for one selection: computed once per snapshot, so it gives the same value until the
// next change, as useSyncExternalStore requires. An equal value (Object.is) is kept as it was.
function selection<T>(source: DataSource, select: (s: Snapshot) => T): () => T {
  let last: { snapshot: Snapshot; value: T } | null = null;
  return () => {
    const snapshot = source.getSnapshot();
    if (last === null || last.snapshot !== snapshot) {
      const value = select(snapshot);
      last = {
        snapshot,
        value: last !== null && Object.is(last.value, value) ? last.value : value,
      };
    }
    return last.value;
  };
}

/**
 * A part of the snapshot. The component renders again only when that part changes (Object.is),
 * so a tick re-renders only what changed.
 */
export function useSnapshot<T>(select: (s: Snapshot) => T): T {
  const source = useContext(SourceContext);
  if (source === null) throw new Error('useSnapshot must be used inside a DataSourceProvider');
  const get = useMemo(() => selection(source, select), [source, select]);
  return useSyncExternalStore(source.subscribe, get);
}
