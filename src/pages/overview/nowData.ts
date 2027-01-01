// What Now lists, read once: the news in the bell, and the news, the first tile and the list of the
// Overview share it.
import { createContext, createElement, useContext, type ReactNode } from 'react';
import { usePreferences } from '../../app/preferencesContext';
import { selectSnapshot, useSnapshot } from '../../data/source';
import { useNowOf, type NowData } from '../operations/useOperations';

const NowDataContext = createContext<NowData | null>(null);

/**
 * Now's default view: Back today from midnight, a row a cause. The hosts in maintenance are not
 * read, one request or two each on a live site: the step of one shows only once Now has read them.
 */
const VIEW = ['today', 'cause', { watch: false }] as const;

const selectNone = () => null;

/**
 * Around the whole application, for the news in the bell: it reads Now on every page, and only when
 * the reader chose the bell in Profile. Its tree is the same with the other choices, so that a
 * choice draws nothing anew.
 */
export function SharedNowProvider({ children }: { children?: ReactNode }) {
  const isRead = usePreferences().preferences.news === 'bell';
  const now = useNowOf(useSnapshot(isRead ? selectSnapshot : selectNone), ...VIEW);
  return createElement(NowDataContext, { value: now }, children);
}

/** What the bell reads, or null when the news shows elsewhere. */
export const useSharedNow = () => useContext(NowDataContext);

/**
 * For the Overview: the issues of 10,000 hosts are not made twice when the bell has them. Its tree
 * is the same either way, for a choice made in another tab.
 */
export function NowDataProvider({ children }: { children?: ReactNode }) {
  const shared = useSharedNow();
  const own = useNowOf(useSnapshot(shared === null ? selectSnapshot : selectNone), ...VIEW);
  return createElement(NowDataContext, { value: shared ?? own }, children);
}

export function useNowData(): NowData {
  const now = useContext(NowDataContext);
  if (now === null) throw new Error('useNowData needs a NowDataProvider');
  return now;
}
