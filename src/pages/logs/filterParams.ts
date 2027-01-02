import { LOG_LEVELS } from '../../data/logLevels';
import type { LogFilters } from './lines';
import { DEFAULT_RANGE, findRange } from '../../app/timeRange';

/** Every parameter the log filters write, for `withParams`; the range is the shared one's. */
export const LOG_FILTER_KEYS = ['host', 'group', 'rack', 'unit', 'level', 'contains'] as const;

/** The filters as URL parameters, without the range; a default value is left out. */
export function logFilterParams(f: LogFilters): URLSearchParams {
  const p = new URLSearchParams();
  if (f.host !== '') p.set('host', f.host);
  if (f.group !== '') p.set('group', f.group);
  if (f.rack !== '') p.set('rack', f.rack);
  if (f.unit !== '') p.set('unit', f.unit);
  if (!LOG_LEVELS.every((l) => f.levels.has(l))) {
    p.set('level', LOG_LEVELS.filter((l) => f.levels.has(l)).join(','));
  }
  if (f.contains !== '') p.set('contains', f.contains);
  return p;
}

/**
 * The filters and the time range, for a saved filter or a link to a section. The range is always
 * written, the default one too: the default is the Charts preference, which neither must depend on.
 */
export function logFiltersToParams(f: LogFilters, range: string): URLSearchParams {
  const p = logFilterParams(f);
  p.set('range', range);
  return p;
}

/** The filters of URL parameters; an unknown level or range is the default. */
export function logFiltersFromParams(p: URLSearchParams): { filters: LogFilters; range: string } {
  const named = (p.get('level') ?? '').split(',');
  const picked = LOG_LEVELS.filter((l) => named.includes(l));
  const range = p.get('range');
  return {
    filters: {
      host: p.get('host') ?? '',
      group: p.get('group') ?? '',
      rack: p.get('rack') ?? '',
      unit: p.get('unit') ?? '',
      levels: new Set(picked.length === 0 ? LOG_LEVELS : picked),
      contains: p.get('contains') ?? '',
    },
    range: findRange(range)?.value ?? DEFAULT_RANGE,
  };
}
