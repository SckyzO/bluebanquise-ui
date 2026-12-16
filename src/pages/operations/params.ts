import { JOURNAL_CHIPS, type JournalChip } from '../../data/journalKinds';

/** The tabs of the page, in order. The first is the default and has no parameter. */
export const OPERATIONS_TABS = ['journal'] as const;

export type OperationsTab = (typeof OPERATIONS_TABS)[number];

/** The tab of the `tab` parameter: anything unknown, or missing, is the first. */
export function tabOf(params: URLSearchParams): OperationsTab {
  return OPERATIONS_TABS.find((tab) => tab === params.get('tab')) ?? OPERATIONS_TABS[0];
}

/** The parameters with this tab chosen; the other parameters stay. */
export function withTab(params: URLSearchParams, tab: OperationsTab): URLSearchParams {
  const next = new URLSearchParams(params);
  if (tab === OPERATIONS_TABS[0]) next.delete('tab');
  else next.set('tab', tab);
  return next;
}

// An ISO 8601 date-time with its zone: Date.parse alone reads "12" as a date and a time with no
// offset in the local zone.
const ISO_ZONED = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;
const PERIODS = ['24h', '7d', '30d', '90d'] as const;

export type JournalPeriod = (typeof PERIODS)[number];

export interface JournalQuery {
  text: string;
  chip: JournalChip | null;
  period: JournalPeriod;
  node: string;
  group: string | null;
  by: string | null;
  /** UTC ms, from an ISO time. */
  since: number | null;
}

/**
 * The Journal's filters, from a link anyone can craft: a value this reads wrongly (a kind it does
 * not know, a period out of the list, a time that is not a date) is the filter's default.
 */
export function journalParams(params: URLSearchParams): JournalQuery {
  const kind = params.get('kind');
  const period = params.get('period');
  const sinceParam = params.get('since') ?? '';
  const since = ISO_ZONED.test(sinceParam) ? Date.parse(sinceParam) : NaN;
  return {
    text: params.get('jq') ?? '',
    chip: JOURNAL_CHIPS.find((chip) => chip === kind) ?? null,
    period: PERIODS.find((p) => p === period) ?? '90d',
    node: params.get('node') ?? '',
    group: params.get('group') || null,
    by: params.get('by') || null,
    since: Number.isNaN(since) ? null : since,
  };
}
