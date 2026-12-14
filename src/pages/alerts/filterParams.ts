import { FILTER_LABELS, SEVERITIES, type AlertFilter, type StateFilter } from './groups';
import type { RelatedLabel } from './related';

/** Every parameter the alert filter writes, for `withParams`. */
export const ALERT_FILTER_KEYS = ['severity', 'state', 'q', ...FILTER_LABELS] as const;

const STATES: readonly StateFilter[] = ['all', 'firing', 'pending', 'silenced', 'inhibited'];

/** The filter as URL parameters; a default value is left out. No severity at all is `severity=`. */
export function alertFilterToParams(f: AlertFilter): URLSearchParams {
  const p = new URLSearchParams();
  if (!SEVERITIES.every((s) => f.severities.has(s))) {
    p.set('severity', SEVERITIES.filter((s) => f.severities.has(s)).join(','));
  }
  if (f.state !== 'all') p.set('state', f.state);
  if (f.query !== '') p.set('q', f.query);
  for (const label of FILTER_LABELS) {
    const value = f[label];
    if (value !== undefined && value !== '') p.set(label, value);
  }
  return p;
}

/** The filter of URL parameters; an unknown severity or state, and an empty label, are the default. */
export function alertFilterFromParams(p: URLSearchParams): AlertFilter {
  const raw = p.get('severity');
  const named = (raw ?? '').split(',');
  const picked = SEVERITIES.filter((s) => named.includes(s));
  // `severity=` is none picked; a value with no known severity is the default, every one.
  const severities = new Set(
    raw === null || (raw !== '' && picked.length === 0) ? SEVERITIES : picked
  );
  const state = p.get('state');
  const filter: AlertFilter = {
    severities,
    state: STATES.find((s) => s === state) ?? 'all',
    query: p.get('q') ?? '',
  };
  for (const label of FILTER_LABELS) {
    const value = p.get(label);
    if (value) filter[label] = value;
  }
  return filter;
}

/**
 * The Alerts page filtered on one label: a rack, a function group, a hardware group or a
 * partition has its own filter. An alert name has none, so it goes to the search, which reads names.
 */
export function alertsFilteredOn(label: RelatedLabel, value: string): string {
  const p = new URLSearchParams();
  p.set(label === 'name' ? 'q' : label, value);
  return `/alerts?${p.toString()}`;
}
