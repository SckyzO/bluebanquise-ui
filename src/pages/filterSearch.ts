import type { FilterPage } from '../app/savedFilters';
import { alertFilterFromParams, alertFilterToParams } from './alerts/filterParams';
import { ruleChipOf } from './alerts/ruleRows';
import { statesParam } from '../app/watchList';
import { fold } from '../data/nodeset';
import { inInventory, parseNodesParam, parseStates } from './hosts/hostRows';
import { logFiltersFromParams, logFiltersToParams } from './logs/filterParams';

// The node set of a Hosts link as the page applies it, folded; none when the page would ignore it
// (it does not parse, is too long or names a host the inventory lacks).
function foldedNodes(param: string | null, known: ReadonlySet<string>): string | null {
  const names = inInventory(parseNodesParam(param), known);
  return names === null ? null : fold(names);
}

/**
 * The filters of `current` that belong to `page`, written as the page writes them: the page's own
 * parameters only, in their canonical form. An open `?alert=` or a parameter that is not a filter
 * never gets in. A Logs filter keeps `range`, the range in effect (the URL's, the session's or the
 * Charts default), since the URL may carry none. A filter of the alert rules keeps their tab, which
 * tells it from one of the alerts. `known` is the inventory's host names: a Hosts node set that names
 * another host is no filter.
 */
export function pageSearch(
  page: FilterPage,
  current: URLSearchParams,
  range: string,
  known: ReadonlySet<string>
): string {
  if (page === 'alerts' && current.get('tab') === 'rules') {
    const p = new URLSearchParams({ tab: 'rules' });
    const chip = ruleChipOf(current.get('rule'));
    if (chip !== 'all') p.set('rule', chip);
    const q = current.get('q') ?? '';
    if (q !== '') p.set('q', q);
    return p.toString();
  }
  if (page === 'alerts') return alertFilterToParams(alertFilterFromParams(current)).toString();
  if (page === 'logs') {
    const { filters } = logFiltersFromParams(current);
    return logFiltersToParams(filters, range).toString();
  }
  const p = new URLSearchParams();
  const states = statesParam(parseStates(current.get('state')));
  if (states !== '') p.set('state', states);
  const group = current.get('group') ?? '';
  if (group !== '') p.set('group', group);
  const nodes = foldedNodes(current.get('nodes'), known);
  if (nodes !== null) p.set('nodes', nodes);
  const q = current.get('q') ?? '';
  if (q !== '') p.set('q', q);
  return p.toString();
}
