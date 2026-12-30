import type { AlertsHour } from './model';
import { useSource } from './source';
import { usePolledQuery } from './usePolledQuery';

const DAY_MS = 24 * 3_600_000;
/** The last hour goes on: each minute it is another one. */
const REFRESH_MS = 60_000;

/**
 * How many alerts fired in each of the last 24 hours; null before the first answer. With an `error`,
 * the hours are those of the last answer: they no longer end now.
 */
export function useAlertsDay(): { hours: AlertsHour[] | null; error: string | null } {
  const source = useSource();
  const { value, error } = usePolledQuery(
    'alertsDay',
    DAY_MS,
    false,
    null,
    ({ end, signal }) => source.queryAlertsDay({ end, signal }),
    () => null,
    REFRESH_MS
  );
  return { hours: value, error };
}
