import { defineTabs } from '../tabParam';

export const SETTINGS_TABS = defineTabs(['general', 'pages', 'node-map', 'operations', 'data']);
export type SettingsTab = (typeof SETTINGS_TABS.keys)[number];

export const SETTINGS_TAB_LABELS: Record<SettingsTab, string> = {
  general: 'General',
  pages: 'Pages',
  'node-map': 'Node map',
  operations: 'Operations',
  data: 'Data & deployment',
};

/** The tab of a field, by the start of its dotted name; a field not listed is a general one. */
const TAB_OF_PREFIX: readonly (readonly [string, SettingsTab])[] = [
  ['overview.', 'pages'],
  ['maps.', 'pages'],
  ['slurm.', 'pages'],
  ['alerts.', 'pages'],
  ['hosts.', 'pages'],
  ['nodeMapStyle.', 'node-map'],
  ['operations.', 'operations'],
  ['kpis.', 'data'],
  ['sources.', 'data'],
];

export function tabOfField(field: string): SettingsTab {
  return TAB_OF_PREFIX.find(([prefix]) => field.startsWith(prefix))?.[1] ?? 'general';
}

/** The first tab, in tab order, that holds a field in error. */
export function firstErrorTab(errors: Readonly<Record<string, string>>): SettingsTab | null {
  const tabs = new Set(Object.keys(errors).map(tabOfField));
  return SETTINGS_TABS.keys.find((tab) => tabs.has(tab)) ?? null;
}

/** The sections of the old Configuration tab, by anchor, and the tab each one moved to. */
const TAB_OF_ANCHOR: Record<string, SettingsTab> = {
  cluster: 'general',
  links: 'general',
  slurm: 'pages',
  'host-page': 'pages',
  'node-map-style': 'node-map',
  operations: 'operations',
  'tile-expressions': 'data',
  'data-sources': 'data',
  'config-file': 'data',
};

/**
 * Where an old Settings link now lives, or null when the URL is already right. A current `?tab=`
 * wins; an anchor picks the tab only when the tab is missing or old. The redirect drops the hash.
 */
export function settingsRedirect(search: string, hash: string): string | null {
  const params = new URLSearchParams(search);
  const tab = params.get('tab');
  if (tab === 'preferences') return `/profile${search}`;
  if (tab !== null && SETTINGS_TABS.keys.some((key) => key === tab)) return null;
  const target = TAB_OF_ANCHOR[hash.replace(/^#/, '')];
  if (tab !== 'configuration' && target === undefined) return null;
  params.set('tab', target ?? 'general');
  return `/settings?${params.toString()}`;
}
