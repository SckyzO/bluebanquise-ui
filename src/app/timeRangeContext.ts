import { createContext, useCallback, useContext, useEffect } from 'react';
import { useSearchParams } from 'react-router';
import { withParams } from './withParams';
import { usePreferences } from './preferencesContext';
import { DEFAULT_RANGE, findRange } from './timeRange';

export type SessionRange = { pick: string | null; setPick: (range: string) => void };

// Without a provider (most page tests) no pick is held: the URL and the default still apply.
export const TimeRangeContext = createContext<SessionRange>({ pick: null, setPick: () => {} });

/**
 * The range of the page: the `range` parameter, then the last pick of the session, then the Charts
 * default. An unknown value in any of them is ignored. A valid `range` parameter becomes the
 * session's pick, and a page that has none writes the pick into its URL (replacing the entry), so
 * a reload or a shared link keeps the range. The default never goes into the URL.
 */
export function useTimeRange(): { range: string; rangeMs: number; setRange: (r: string) => void } {
  const [params, setParams] = useSearchParams();
  const { pick, setPick } = useContext(TimeRangeContext);
  const { preferences } = usePreferences();
  const fromUrl = findRange(params.get('range'));
  const chosen =
    fromUrl ??
    findRange(pick) ??
    findRange(preferences.charts.defaultRange) ??
    findRange(DEFAULT_RANGE)!;
  const picked = findRange(pick);
  useEffect(() => {
    if (fromUrl !== undefined) {
      if (fromUrl.value !== pick) setPick(fromUrl.value);
    } else if (picked !== undefined) {
      setParams(
        (current) => withParams(current, ['range'], new URLSearchParams({ range: picked.value })),
        {
          replace: true,
        }
      );
    }
  }, [fromUrl, pick, picked, setPick, setParams]);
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
