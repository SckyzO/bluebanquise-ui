import { LOKI_LEVELS } from './levels';
import type { LogFilters } from './lines';
import { RANGES } from './ranges';

/** Every parameter the log filters write, for `withParams`. */
export const LOG_FILTER_KEYS = ['host', 'group', 'unit', 'level', 'contains', 'range'] as const;

const DEFAULT_RANGE = '15m';

/** The filters and the time range as URL parameters; a default value is left out. */
export function logFiltersToParams(f: LogFilters, range: string): URLSearchParams {
  const p = new URLSearchParams();
  if (f.host !== '') p.set('host', f.host);
  if (f.group !== '') p.set('group', f.group);
  if (f.unit !== '') p.set('unit', f.unit);
  if (!LOKI_LEVELS.every((l) => f.levels.has(l))) {
    p.set('level', LOKI_LEVELS.filter((l) => f.levels.has(l)).join(','));
  }
  if (f.contains !== '') p.set('contains', f.contains);
  if (range !== DEFAULT_RANGE) p.set('range', range);
  return p;
}

/** The filters of URL parameters; an unknown level or range is the default. */
export function logFiltersFromParams(p: URLSearchParams): { filters: LogFilters; range: string } {
  const named = (p.get('level') ?? '').split(',');
  const picked = LOKI_LEVELS.filter((l) => named.includes(l));
  const range = p.get('range');
  return {
    filters: {
      host: p.get('host') ?? '',
      group: p.get('group') ?? '',
      unit: p.get('unit') ?? '',
      levels: new Set(picked.length === 0 ? LOKI_LEVELS : picked),
      contains: p.get('contains') ?? '',
    },
    range: RANGES.find((r) => r.value === range)?.value ?? DEFAULT_RANGE,
  };
}
