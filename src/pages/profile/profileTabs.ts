import { defineTabs } from '../tabParam';

export const PROFILE_TABS = defineTabs([
  'account',
  'appearance',
  'preferences',
  'node-map',
  'saved-filters',
  'browser-data',
]);

export type ProfileTab = (typeof PROFILE_TABS.keys)[number];
