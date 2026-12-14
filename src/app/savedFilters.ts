import { alertFilterFromParams, alertFilterToParams } from '../pages/alerts/filterParams';
import { parseStates, statesParam } from '../pages/hosts/hostRows';
import { logFiltersFromParams, logFiltersToParams } from '../pages/logs/filterParams';

export type FilterPage = 'alerts' | 'hosts' | 'logs';

export const FILTER_PAGES: readonly FilterPage[] = ['alerts', 'hosts', 'logs'];

/** Where each page lives: a saved filter opens at this path, with its `search`. */
export const FILTER_PATHS: Record<FilterPage, string> = {
  alerts: '/alerts',
  hosts: '/hosts',
  logs: '/logs',
};

export const FILTER_PAGE_LABELS: Record<FilterPage, string> = {
  alerts: 'Alerts',
  hosts: 'Hosts',
  logs: 'Logs',
};

/** At most this many saved filters on one page. */
export const MAX_PER_PAGE = 50;

/** The longest name of a saved filter, in characters. */
export const NAME_MAX = 60;

export interface SavedFilter {
  id: string;
  page: FilterPage;
  name: string;
  /** The page's own filter parameters as a query string, without `?` and without `alert=`. */
  search: string;
  createdAt: number;
}

export type AddResult = { list: SavedFilter[] } | { error: 'duplicate' | 'full' };

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * The list with `f` added, or why it cannot be: a name already used on the same page (compared
 * without case and without the spaces around it), or a page that already has 50.
 */
export function addFilter(
  list: readonly SavedFilter[],
  f: Omit<SavedFilter, 'id' | 'createdAt'>,
  now: number
): AddResult {
  const onPage = list.filter((s) => s.page === f.page);
  if (onPage.some((s) => sameName(s.name, f.name))) return { error: 'duplicate' };
  if (onPage.length >= MAX_PER_PAGE) return { error: 'full' };
  // One more than the largest id, so that an id is never given twice, a removal included.
  const id = String(Math.max(0, ...list.map((s) => Number(s.id) || 0)) + 1);
  return { list: [...list, { ...f, name: f.name.trim(), id, createdAt: now }] };
}

/** The address of a saved filter: its page, with its filters. */
export const filterUrl = (f: Pick<SavedFilter, 'page' | 'search'>) =>
  f.search === '' ? FILTER_PATHS[f.page] : `${FILTER_PATHS[f.page]}?${f.search}`;

export const removeFilter = (list: readonly SavedFilter[], id: string): SavedFilter[] =>
  list.filter((s) => s.id !== id);

/**
 * The filters of `current` that belong to `page`, written as the page writes them: the page's own
 * parameters only, in their canonical form. An open `?alert=` or a parameter that is not a filter
 * never gets in.
 */
export function pageSearch(page: FilterPage, current: URLSearchParams): string {
  if (page === 'alerts') return alertFilterToParams(alertFilterFromParams(current)).toString();
  if (page === 'logs') {
    const { filters, range } = logFiltersFromParams(current);
    return logFiltersToParams(filters, range).toString();
  }
  const p = new URLSearchParams();
  const states = statesParam(parseStates(current.get('state')));
  if (states !== '') p.set('state', states);
  const q = current.get('q') ?? '';
  if (q !== '') p.set('q', q);
  return p.toString();
}

/** A name for the filters of `search`: "critical + warning, firing", "host cn01, last 1h". */
export function defaultFilterName(page: FilterPage, search: string): string {
  const parts = [...new URLSearchParams(search)].map(([key, value]) => {
    if (key === 'q' || key === 'contains') return `"${value}"`;
    if (key === 'severity' || key === 'state' || key === 'level') return value.replace(/,/g, ' + ');
    if (key === 'range') return `last ${value}`;
    return `${key} ${value}`;
  });
  return (parts.length === 0 ? `All ${page}` : parts.join(', ')).slice(0, NAME_MAX);
}
