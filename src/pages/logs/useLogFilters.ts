import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { withParams } from '../../app/withParams';
import { LOG_FILTER_KEYS, logFilterParams, logFiltersFromParams } from './filterParams';
import type { LogFilters } from './lines';
import { useSettled } from './useSettled';

/** How long the text fields wait for the typing to stop before they ask the source again. */
const TYPING_DELAY_MS = 300;

/**
 * The filters of a view of logs. They live in the URL: a reload or a shared link keeps them, and
 * typing replaces the entry. The range is the shared one (`?range=` too), and writing a filter
 * leaves it as it is.
 */
export function useLogFilters(): {
  filters: LogFilters;
  setFilters: (next: LogFilters) => void;
  /** The text fields as of the last pause of the typing in either, to ask the source with. */
  settled: Pick<LogFilters, 'host' | 'contains'>;
} {
  const [params, setParams] = useSearchParams();
  const paramsKey = params.toString();
  const { filters } = useMemo(
    () => logFiltersFromParams(new URLSearchParams(paramsKey)),
    [paramsKey]
  );
  const setFilters = useCallback(
    (next: LogFilters) =>
      setParams((current) => withParams(current, LOG_FILTER_KEYS, logFilterParams(next)), {
        replace: true,
      }),
    [setParams]
  );
  const typed = useMemo(
    () => ({ host: filters.host, contains: filters.contains }),
    [filters.host, filters.contains]
  );
  return { filters, setFilters, settled: useSettled(typed, TYPING_DELAY_MS) };
}
