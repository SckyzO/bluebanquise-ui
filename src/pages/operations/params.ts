import { JOURNAL_CHIPS, type JournalChip } from '../../data/journalKinds';
import type { Stage } from './types';

/** The tabs of the page, in order. The first is the default and has no parameter. */
export const OPERATIONS_TABS = ['now', 'journal'] as const;

export type OperationsTab = (typeof OPERATIONS_TABS)[number];

/** The tab a `tab` parameter, or a tab change, names: anything unknown, or none, is the first. */
export function tabOf(tab: string | null): OperationsTab {
  return OPERATIONS_TABS.find((t) => t === tab) ?? OPERATIONS_TABS[0];
}

/**
 * The parameters a tab change drops, as their meaning is one tab's: `since` is the visit on Now
 * (`?since=visit`) and a time on the Journal.
 */
const DROPPED_ON_TAB_CHANGE = ['since'] as const;

/** The parameters with this tab chosen; the others stay, but those a tab change drops. */
export function withTab(params: URLSearchParams, tab: OperationsTab): URLSearchParams {
  const next = new URLSearchParams(params);
  for (const key of DROPPED_ON_TAB_CHANGE) next.delete(key);
  if (tab === OPERATIONS_TABS[0]) next.delete('tab');
  else next.set('tab', tab);
  return next;
}

// An ISO 8601 date-time with its zone: Date.parse alone reads "12" as a date and a time with no
// offset in the local zone.
const ISO_ZONED = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;
const DAY = 86_400_000;

/** The Journal's periods, shortest first: the label of the select and the window it opens. */
export const PERIODS = {
  '24h': { label: 'Last 24 hours', ms: DAY },
  '7d': { label: 'Last 7 days', ms: 7 * DAY },
  '30d': { label: 'Last 30 days', ms: 30 * DAY },
  '90d': { label: 'Last 90 days', ms: 90 * DAY },
} as const;

export type JournalPeriod = keyof typeof PERIODS;

export const PERIOD_KEYS = Object.keys(PERIODS) as JournalPeriod[];
export const DEFAULT_PERIOD: JournalPeriod = '90d';

export interface JournalFilters {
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
export function journalParams(params: URLSearchParams): JournalFilters {
  const kind = params.get('kind');
  const period = params.get('period');
  const sinceParam = params.get('since') ?? '';
  const since = ISO_ZONED.test(sinceParam) ? Date.parse(sinceParam) : NaN;
  return {
    text: params.get('jq') ?? '',
    chip: JOURNAL_CHIPS.find((chip) => chip === kind) ?? null,
    period: PERIOD_KEYS.find((p) => p === period) ?? DEFAULT_PERIOD,
    node: params.get('node') ?? '',
    group: params.get('group') || null,
    by: params.get('by') || null,
    since: Number.isNaN(since) ? null : since,
  };
}

// The stages the URL accepts, each a `Stage` (types.ts).
const NOW_STAGES = ['detected', 'taken', 'maintenance', 'back'] as const satisfies readonly Stage[];
const NOW_WHO = ['all', 'mine', 'unclaimed'] as const;
const NOW_GROUPS = ['cause', 'person', 'rack'] as const;

export interface NowFilters {
  stage: Stage | null;
  who: (typeof NOW_WHO)[number];
  /** Now's "Group by", from `?groupby=`: `?group=` is the Journal's function-group filter. */
  groupby: (typeof NOW_GROUPS)[number];
  q: string;
  /** `?since=visit`: the window opens at the last visit. */
  sinceVisit: boolean;
}

/** The Now tab's filters: a value this does not read is the filter's default, never an error. */
export function nowParams(params: URLSearchParams): NowFilters {
  const stage = params.get('stage');
  const who = params.get('who');
  const groupby = params.get('groupby');
  return {
    stage: NOW_STAGES.find((s) => s === stage) ?? null,
    who: NOW_WHO.find((w) => w === who) ?? NOW_WHO[0],
    groupby: NOW_GROUPS.find((g) => g === groupby) ?? NOW_GROUPS[0],
    q: params.get('q') ?? '',
    sinceVisit: params.get('since') === 'visit',
  };
}
