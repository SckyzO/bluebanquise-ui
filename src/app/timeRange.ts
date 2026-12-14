/** The ranges the charts and the logs offer, from 5 minutes to 7 days. */
export const RANGES = [
  { value: '5m', label: 'Last 5 minutes', ms: 300_000 },
  { value: '15m', label: 'Last 15 minutes', ms: 900_000 },
  { value: '30m', label: 'Last 30 minutes', ms: 1_800_000 },
  { value: '1h', label: 'Last hour', ms: 3_600_000 },
  { value: '6h', label: 'Last 6 hours', ms: 21_600_000 },
  { value: '24h', label: 'Last 24 hours', ms: 86_400_000 },
  { value: '7d', label: 'Last 7 days', ms: 604_800_000 },
];

/** The range of a session that has picked none and has no Charts default of its own. */
export const DEFAULT_RANGE = '30m';

/** The one place a range value is read: an unknown value is `undefined`. */
export const findRange = (value: string | null | undefined) =>
  RANGES.find((r) => r.value === value);

/** The range as a phrase for a subtitle or a label: "last 6 hours". */
export const rangePhrase = (value: string) => findRange(value)?.label.toLowerCase() ?? value;
