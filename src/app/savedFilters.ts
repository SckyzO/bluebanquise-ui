import { onRulesTab } from './rulesTab';
import { rangePhrase } from './timeRange';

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

export type RenameResult = { list: SavedFilter[] } | { error: 'empty' | 'long' | 'duplicate' };

/**
 * The list with filter `id` renamed, or why it cannot be: an empty name, one over 60 characters,
 * or a name another filter of the same page already uses (the filter's own name does not count, so
 * only its case can change). An unknown id leaves the list as it is.
 */
export function renameFilter(list: readonly SavedFilter[], id: string, name: string): RenameResult {
  const target = list.find((s) => s.id === id);
  if (target === undefined) return { list: [...list] };
  const trimmed = name.trim();
  if (trimmed === '') return { error: 'empty' };
  if (trimmed.length > NAME_MAX) return { error: 'long' };
  if (list.some((s) => s.id !== id && s.page === target.page && sameName(s.name, trimmed))) {
    return { error: 'duplicate' };
  }
  return { list: list.map((s) => (s.id === id ? { ...s, name: trimmed } : s)) };
}

/** The address of a saved filter: its page, with its filters. */
export const filterUrl = (f: Pick<SavedFilter, 'page' | 'search'>) =>
  f.search === '' ? FILTER_PATHS[f.page] : `${FILTER_PATHS[f.page]}?${f.search}`;

export const removeFilter = (list: readonly SavedFilter[], id: string): SavedFilter[] =>
  list.filter((s) => s.id !== id);

/**
 * A name for the filters of `search`: "Critical + warning, firing", "Host cn01, last hour", or
 * "Rules: critical" for those of the alert rules, the one tab that a search names.
 */
export function defaultFilterName(page: FilterPage, search: string): string {
  let range: string | null = null;
  const parts: string[] = [];
  const params = new URLSearchParams(search);
  const ofRules = onRulesTab(params);
  params.delete('tab');
  for (const [key, value] of params) {
    if (key === 'range') range = rangePhrase(value);
    else if (key === 'q' || key === 'contains') parts.push(`"${value}"`);
    // No severity picked is written `severity=`.
    else if (key === 'severity' && value === '') parts.push('No severity');
    else if (key === 'severity' || key === 'state' || key === 'level' || key === 'rule') {
      parts.push(value.replace(/,/g, ' + '));
    } else parts.push(`${key} ${value}`);
  }
  // The range alone is not a name: "All logs, last 30 minutes".
  if (parts.length === 0) parts.push(`All ${ofRules ? 'rules' : page}`);
  else if (ofRules) parts[0] = `Rules: ${parts[0]}`;
  if (range !== null) parts.push(range);
  const name = parts.join(', ');
  return (name.charAt(0).toUpperCase() + name.slice(1)).slice(0, NAME_MAX);
}
