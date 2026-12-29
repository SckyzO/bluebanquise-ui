// What Now lists, read once for the Overview: its line of the visit, its first tile and its list
// share it.
import { createContext, createElement, useContext, type ReactNode } from 'react';
import { useOperations, type NowData } from '../operations/useOperations';

const NowDataContext = createContext<NowData | null>(null);

/**
 * Now's default view: Back today from midnight, a row a cause. The hosts in maintenance are not
 * read, one request or two each on a live site: the step of one shows only once Now has read them.
 */
export function NowDataProvider({ children }: { children?: ReactNode }) {
  const now = useOperations('today', 'cause', { watch: false });
  return createElement(NowDataContext, { value: now }, children);
}

export function useNowData(): NowData {
  const now = useContext(NowDataContext);
  if (now === null) throw new Error('useNowData needs a NowDataProvider');
  return now;
}
