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
  director: Director;
  children?: ReactNode;
}) {
  return createElement(DirectorContext, { value: director }, children);
}

/** The Director of the simulator, or null when the data does not come from one. */
export function useDirector(): Director | null {
  return useContext(DirectorContext);
}

export function useDirectorState(director: Director): DirectorState {
  return useSyncExternalStore(director.subscribe, director.getState);
}
