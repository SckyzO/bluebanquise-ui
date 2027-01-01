import type { NotifyFrom } from './notify/burst';
import { validateNodeMapStyle, type NodeMapStyle } from '../components/nodeMapStyle';
import { DEFAULT_RANGE, findRange } from './timeRange';
import { FILTER_PAGES, MAX_PER_PAGE, NAME_MAX, type SavedFilter } from './savedFilters';

const STORAGE_KEY = 'bbui.preferences';

export type TimeZonePref = 'local' | 'utc';

export interface NotificationPrefs {
  /** System notifications, while the tab is hidden. */
  browser: boolean;
  sound: boolean;
  /** The lowest severity that notifies. */
  from: NotifyFrom;
  /** One notification per 10-second burst, rather than one per alert. */
  group: boolean;
}

export interface KeyboardPrefs {
  /** Single-key shortcuts (WCAG 2.1.4): off turns every one of them off. */
  single: boolean;
}

export interface ChartsPrefs {
  /** The range Overview, Host and Logs open at; one of `RANGES`. */
  defaultRange: string;
}

/** What the Overview's "What happened" lists: every event, or what people did. */
export const WHAT_HAPPENED = ['all', 'actions'] as const;
export type WhatHappened = (typeof WHAT_HAPPENED)[number];

/** Where the Overview and Operations say what is new since the visit: one place at a time. */
export const NEWS_PLACES = ['counter', 'banner', 'bell'] as const;
export type NewsPlace = (typeof NEWS_PLACES)[number];

// Later slices join this record one by one; `version` stays 1 while a missing field only means
// "use its default".
export interface Preferences {
  version: 1;
  times: TimeZonePref;
  notifications: NotificationPrefs;
  keyboard: KeyboardPrefs;
  charts: ChartsPrefs;
  /** Filters of Alerts, Hosts and Logs saved under a name: 50 per page at most. */
  savedFilters: readonly SavedFilter[];
  whatHappened: WhatHappened;
  news: NewsPlace;
  /** A personal node map style; null follows the site's. */
  nodeMapStyle: NodeMapStyle | null;
}

export const DEFAULT_PREFERENCES: Readonly<Preferences> = Object.freeze({
  version: 1,
  times: 'local',
  // Frozen too: the defaults are shared by every reader, a nested write would change them for all.
  notifications: Object.freeze({ browser: false, sound: false, from: 'critical', group: true }),
  keyboard: Object.freeze({ single: true }),
  charts: Object.freeze({ defaultRange: DEFAULT_RANGE }),
  savedFilters: Object.freeze<SavedFilter[]>([]),
  whatHappened: 'all',
  news: 'counter',
  nodeMapStyle: null,
});

const TIME_ZONES: readonly TimeZonePref[] = ['local', 'utc'];
const NOTIFY_FROM: readonly NotifyFrom[] = ['critical', 'warning'];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const flag = (value: unknown, fallback: boolean) => (typeof value === 'boolean' ? value : fallback);

function loadNotifications(stored: unknown): NotificationPrefs {
  const defaults = DEFAULT_PREFERENCES.notifications;
  if (!isRecord(stored)) return defaults;
  return {
    browser: flag(stored.browser, defaults.browser),
    sound: flag(stored.sound, defaults.sound),
    from: NOTIFY_FROM.find((from) => from === stored.from) ?? defaults.from,
    group: flag(stored.group, defaults.group),
  };
}

function loadKeyboard(stored: unknown): KeyboardPrefs {
  const defaults = DEFAULT_PREFERENCES.keyboard;
  if (!isRecord(stored)) return defaults;
  return { single: flag(stored.single, defaults.single) };
}

function loadCharts(stored: unknown): ChartsPrefs {
  const defaults = DEFAULT_PREFERENCES.charts;
  if (!isRecord(stored)) return defaults;
  const range = findRange(typeof stored.defaultRange === 'string' ? stored.defaultRange : null);
  return { defaultRange: range?.value ?? defaults.defaultRange };
}

// Each entry is read on its own too: a stored filter that is invalid, or whose id or name is
// already taken, or that is past the 50 of its page, is left out; the others stay.
function loadSavedFilters(stored: unknown): readonly SavedFilter[] {
  if (!Array.isArray(stored)) return DEFAULT_PREFERENCES.savedFilters;
  const kept: SavedFilter[] = [];
  const ids = new Set<string>();
  for (const entry of stored as unknown[]) {
    if (!isRecord(entry)) continue;
    const { id, page, name, search, createdAt } = entry;
    const valid =
      typeof id === 'string' &&
      id !== '' &&
      FILTER_PAGES.some((p) => p === page) &&
      typeof name === 'string' &&
      name.trim() !== '' &&
      name.length <= NAME_MAX &&
      typeof search === 'string' &&
      typeof createdAt === 'number' &&
      Number.isFinite(createdAt);
    if (!valid || ids.has(id)) continue;
    const onPage = kept.filter((f) => f.page === page);
    const taken = onPage.some((f) => f.name.trim().toLowerCase() === name.trim().toLowerCase());
    if (taken || onPage.length >= MAX_PER_PAGE) continue;
    ids.add(id);
    kept.push({ id, page: page as SavedFilter['page'], name, search, createdAt });
  }
  return kept;
}

// Preferences show no banner: what the validation reports is dropped, what it repairs stays.
function loadNodeMapStyle(stored: unknown): NodeMapStyle | null {
  return isRecord(stored) ? validateNodeMapStyle(stored).style : null;
}

// Each field is read on its own: a stored value that is invalid costs that field its default,
// not the whole record.
export function loadPreferences(): Preferences {
  let stored: unknown;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === null) return DEFAULT_PREFERENCES;
    stored = JSON.parse(raw);
  } catch {
    // Unreadable storage or corrupt JSON: preferences are not worth a crash, start from the defaults.
    return DEFAULT_PREFERENCES;
  }
  if (!isRecord(stored)) return DEFAULT_PREFERENCES;
  return {
    version: 1,
    times: TIME_ZONES.find((zone) => zone === stored.times) ?? DEFAULT_PREFERENCES.times,
    notifications: loadNotifications(stored.notifications),
    keyboard: loadKeyboard(stored.keyboard),
    charts: loadCharts(stored.charts),
    savedFilters: loadSavedFilters(stored.savedFilters),
    whatHappened:
      WHAT_HAPPENED.find((only) => only === stored.whatHappened) ??
      DEFAULT_PREFERENCES.whatHappened,
    news: NEWS_PLACES.find((place) => place === stored.news) ?? DEFAULT_PREFERENCES.news,
    nodeMapStyle: loadNodeMapStyle(stored.nodeMapStyle),
  };
}

export function savePreferences(preferences: Preferences): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(preferences));
  } catch {
    // Blocked or full storage only costs the persistence; it must not break the UI.
  }
}
