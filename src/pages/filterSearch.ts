import { onRulesTab, rulesParams } from '../app/rulesTab';
import type { FilterPage } from '../app/savedFilters';
import { alertFilterFromParams, alertFilterToParams } from './alerts/filterParams';
import { ruleChipOf } from './alerts/ruleRows';
import { statesParam } from '../app/watchList';
import { fold, NODESET_TEXT_MAX } from '../data/nodeset';
import { parseNodesParam, parseStates } from './hosts/hostRows';
import { logFiltersFromParams, logFiltersToParams } from './logs/filterParams';

// The node set of a Hosts link, folded; none when the page would ignore it (it does not parse or is
// too long). It keeps the hosts that are not in the inventory: without them, a set that has no other
// would be no filter. One that folds into a text too long to open again stays as it is written.
function foldedNodes(param: string | null): string | null {
  const names = parseNodesParam(param);
  if (names === null) return null;
  const folded = fold(names);
  return folded.length <= NODESET_TEXT_MAX ? folded : param;
}

/**
 * The filters of `current` that belong to `page`, written as the page writes them: the page's own
 * parameters only, in their canonical form. An open `?alert=` or a parameter that is not a filter
 * never gets in. A Logs filter keeps `range`, the range in effect (the URL's, the session's or the
 * Charts default), since the URL may carry none. A filter of the alert rules keeps their tab, which
 * tells it from one of the alerts.
 */
export function pageSearch(page: FilterPage, current: URLSearchParams, range: string): string {
  if (page === 'alerts' && onRulesTab(current)) {
    const chip = ruleChipOf(current.get('rule'));
    const rule = chip === 'all' ? '' : chip;
    return rulesParams({ rule, q: current.get('q') ?? '' }).toString();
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
  const nodes = foldedNodes(current.get('nodes'));
  if (nodes !== null) p.set('nodes', nodes);
  const q = current.get('q') ?? '';
  if (q !== '') p.set('q', q);
  return p.toString();
}
