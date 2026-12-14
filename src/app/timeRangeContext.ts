import { createContext, useCallback, useContext } from 'react';
import { useSearchParams } from 'react-router';
import { withParams } from '../pages/withParams';
import { usePreferences } from './preferencesContext';
import { DEFAULT_RANGE, findRange } from './timeRange';

export type SessionRange = { pick: string | null; setPick: (range: string) => void };

// Without a provider (most page tests) no pick is held: the URL and the default still apply.
export const TimeRangeContext = createContext<SessionRange>({ pick: null, setPick: () => {} });

/**
 * The range of the page: the `range` parameter, then the last pick of the session, then the Charts
 * default. An unknown value in any of them is ignored. The URL carries it between pages only when
 * a link does; the session pick carries it the rest of the time.
 */
export function useTimeRange(): { range: string; rangeMs: number; setRange: (r: string) => void } {
  const [params, setParams] = useSearchParams();
  const { pick, setPick } = useContext(TimeRangeContext);
  const { preferences } = usePreferences();
  const chosen =
    findRange(params.get('range')) ??
    findRange(pick) ??
    findRange(preferences.charts.defaultRange) ??
    findRange(DEFAULT_RANGE)!;
  const setRange = useCallback(
    (next: string) => {
      if (!findRange(next)) return;
      setPick(next);
      setParams((current) => withParams(current, ['range'], new URLSearchParams({ range: next })), {
        replace: true,
      });
    },
    [setParams, setPick]
  );
  return { range: chosen.value, rangeMs: chosen.ms, setRange };
}
