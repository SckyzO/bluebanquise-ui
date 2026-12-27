import { JOURNAL_CHIPS, type JournalChip } from '../../data/journalKinds';
import type { Can } from '../../data/source';
import type { Stage } from './types';

/** What the page reads of `Can`: what the source cannot serve is absent, and a link to it opens Now. */
type PageCan = Pick<Can, 'store' | 'actions' | 'plans'>;
const EVERYTHING: PageCan = { store: true, actions: true, plans: true };

/**
 * Whether the returns to production, and the maintenances started, can be said: the store knows them
 * from the actions sent through BBUI. Where BBUI sends none, it would say 0 on a day when twenty
 * nodes came back. A plan's ending writes returns too: this changes once a source has plans without
 * actions.
 */
export const hasBack = ({ store, actions }: Pick<Can, 'store' | 'actions'>): boolean =>
  store && actions;

/** The tabs of the page, in order. The first is the default and has no parameter. */
export const OPERATIONS_TABS = ['now', 'journal', 'planned'] as const;

export type OperationsTab = (typeof OPERATIONS_TABS)[number];

/**
 * The tab a `tab` parameter, or a tab change, names: anything unknown, none, or one the source
 * cannot serve is the first.
 */
export function tabOf(tab: string | null, { store, plans } = EVERYTHING): OperationsTab {
  if (!store || (tab === 'planned' && !plans)) return OPERATIONS_TABS[0];
  return OPERATIONS_TABS.find((t) => t === tab) ?? OPERATIONS_TABS[0];
}

/**
 * The parameters a tab change drops, as their meaning is one tab's: `since` is the visit on Now
 * (`?since=visit`) and a time on the Journal.
 */
const DROPPED_ON_TAB_CHANGE = ['since'] as const;

/**
 * The parameters with this tab chosen; the others stay, but those a tab change drops, and the
 * panels' `?plan=` and `?issue=`, which close as Planned and Now are left.
 */
export function withTab(params: URLSearchParams, tab: OperationsTab): URLSearchParams {
  const next = new URLSearchParams(params);
  for (const key of DROPPED_ON_TAB_CHANGE) next.delete(key);
  if (tab === OPERATIONS_TABS[0]) next.delete('tab');
  else next.set('tab', tab);
  if (tab !== 'planned') next.delete('plan');
  if (tab !== 'now') next.delete('issue');
  return next;
}

// An ISO 8601 date-time with its zone: Date.parse alone reads "12" as a date and a time with no
// offset in the local zone.
const ISO_ZONED = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;
const DAY = 86_400_000;

// A day of the calendar: `2026-12-14`.
const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Whether `YYYY-MM-DD` names a day that exists. The format allows any day from 01 to 31, and
 * Date rolls a day past the end of its month over (2026-02-30 is 2026-03-02): a real day reads
 * back the same.
 */
function isRealDay(text: string): boolean {
  const day = ISO_DAY.exec(text);
  return (
    day !== null &&
    new Date(Date.UTC(Number(day[1]), Number(day[2]) - 1, Number(day[3])))
      .toISOString()
      .slice(0, 10) === text
  );
}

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
  const since =
    ISO_ZONED.test(sinceParam) && isRealDay(sinceParam.slice(0, 10)) ? Date.parse(sinceParam) : NaN;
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

/** The stages of Now, in order: Taken is what the store says, Back today what `hasBack` says. */
export const nowStages = (can: Pick<Can, 'store' | 'actions'>): readonly Stage[] =>
  NOW_STAGES.filter((s) => (s !== 'taken' || can.store) && (s !== 'back' || hasBack(can)));

/** What Now can group its rows by: a person holds a node by a claim, which the store keeps. */
export const nowGroups = ({ store }: Pick<Can, 'store'>): readonly NowFilters['groupby'][] =>
  store ? NOW_GROUPS : NOW_GROUPS.filter((g) => g !== 'person');

export interface NowFilters {
  stage: Stage | null;
  who: (typeof NOW_WHO)[number];
  /** Now's "Group by", from `?groupby=`: `?group=` is the Journal's function-group filter. */
  groupby: (typeof NOW_GROUPS)[number];
  q: string;
  /** `?since=visit`: the window opens at the last visit. */
  sinceVisit: boolean;
  /**
   * `?issue=`, a node of the item whose panel is open: kept whatever it is, as the panel says what
   * it finds.
   */
  issue: string | null;
}

/** The Now tab's filters: a value this does not read is the filter's default, never an error. */
export function nowParams(params: URLSearchParams, can = EVERYTHING): NowFilters {
  const stage = params.get('stage');
  const who = params.get('who');
  const groupby = params.get('groupby');
  return {
    stage: nowStages(can).find((s) => s === stage) ?? null,
    who: (can.store && NOW_WHO.find((w) => w === who)) || NOW_WHO[0],
    groupby: nowGroups(can).find((g) => g === groupby) ?? NOW_GROUPS[0],
    q: params.get('q') ?? '',
    sinceVisit: can.store && params.get('since') === 'visit',
    issue: params.get('issue') || null,
  };
}

export interface PlannedFilters {
  /** `?week=`, a day the week holds; null is the current week. */
  week: string | null;
  /** `?plan=`, the plan whose panel is open: kept whatever it is, as the panel says what it finds. */
  plan: string | null;
}

/**
 * The Planned tab's parameters. A week is a real day, `YYYY-MM-DD`, that reads back the same
 * (2026-02-30 does not): anything else is the current week, as null says. The tab snaps it to its
 * Monday.
 */
export function plannedParams(params: URLSearchParams): PlannedFilters {
  const week = params.get('week');
  return {
    week: week !== null && isRealDay(week) ? week : null,
    plan: params.get('plan') || null,
  };
}
