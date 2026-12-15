import type { FilterPage } from '../app/savedFilters';
import { alertFilterFromParams, alertFilterToParams } from './alerts/filterParams';
import { statesParam } from '../app/watchList';
import { NodesetError, expand, fold } from '../data/nodeset';
import { parseStates } from './hosts/hostRows';
import { logFiltersFromParams, logFiltersToParams } from './logs/filterParams';

// The node set of a Hosts link, folded; none when it does not parse. The inventory is not known
// here: a set that names an unknown host is kept, and the page ignores it as it does in the URL.
function foldedNodes(param: string | null): string | null {
  if (param === null) return null;
  try {
    const names = expand(param);
    return names.length > 0 ? fold(names) : null;
  } catch (e) {
    if (e instanceof NodesetError) return null;
    throw e;
  }
}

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
  const nodes = foldedNodes(current.get('nodes'));
  if (nodes !== null) p.set('nodes', nodes);
  const q = current.get('q') ?? '';
  if (q !== '') p.set('q', q);
  return p.toString();
}
