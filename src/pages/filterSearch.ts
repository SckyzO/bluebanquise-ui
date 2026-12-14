import type { FilterPage } from '../app/savedFilters';
import { alertFilterFromParams, alertFilterToParams } from './alerts/filterParams';
import { statesParam } from '../app/watchList';
import { parseStates } from './hosts/hostRows';
import { logFiltersFromParams, logFiltersToParams } from './logs/filterParams';

/**
 * The filters of `current` that belong to `page`, written as the page writes them: the page's own
 * parameters only, in their canonical form. An open `?alert=` or a parameter that is not a filter
 * never gets in. A Logs filter keeps `range`, the range in effect (the URL's, the session's or the
 * Charts default), since the URL may carry none.
 */
export function pageSearch(page: FilterPage, current: URLSearchParams, range: string): string {
  if (page === 'alerts') return alertFilterToParams(alertFilterFromParams(current)).toString();
  if (page === 'logs') {
    const { filters } = logFiltersFromParams(current);
    return logFiltersToParams(filters, range).toString();
  }
  const p = new URLSearchParams();
  const states = statesParam(parseStates(current.get('state')));
  if (states !== '') p.set('state', states);
  const q = current.get('q') ?? '';
  if (q !== '') p.set('q', q);
  return p.toString();
}
