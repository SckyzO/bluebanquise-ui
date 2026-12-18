import { useSearchParams } from 'react-router';

export type TabSet<K extends string> = { keys: readonly K[]; of: (param: string | null) => K };

/** The tabs of a page; a missing or unknown `?tab=` is the first one. */
export function defineTabs<const K extends string>(keys: readonly [K, ...K[]]): TabSet<K> {
  return { keys, of: (param) => keys.find((key) => key === param) ?? keys[0] };
}

/** The open tab, kept in `?tab=`. */
export function useTabParam<K extends string>(tabs: TabSet<K>): [K, (next: K) => void] {
  const [params, setParams] = useSearchParams();
  const setTab = (next: K) => {
    // The tab is a view of the page, not a place to come back to: the other parameters stay.
    const merged = new URLSearchParams(params);
    merged.set('tab', next);
    setParams(merged, { replace: true });
  };
  return [tabs.of(params.get('tab')), setTab];
}
