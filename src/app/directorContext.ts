// The Director comes from the simulator, not from the DataSource: a page that finds none shows no
// Director, as the real data source of phase 2 will not have one.
import {
  createContext,
  createElement,
  useContext,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import type { Director, DirectorState } from '../sim/director';

const DirectorContext = createContext<Director | null>(null);

export function DirectorProvider({
  director,
  children,
}: {
  director: Director | null;
  children?: ReactNode;
}) {
  return createElement(DirectorContext, { value: director }, children);
}

/** The Director of the simulator, or null when the data does not come from one. */
export function useDirector(): Director | null {
  return useContext(DirectorContext);
}

const NO_SUBSCRIBE = () => () => {};
const NO_RUN = () => 0;

/**
 * Tells one run of the demo from another: it changes when the Director replaces the world (a reset,
 * a step back). What was read of the older run is another world's. Always 0 with no Director.
 */
export function useRun(): number {
  const director = useDirector();
  return useSyncExternalStore(director?.subscribe ?? NO_SUBSCRIBE, director?.runStart ?? NO_RUN);
}

export function useDirectorState(director: Director): DirectorState {
  return useSyncExternalStore(director.subscribe, director.getState);
}
