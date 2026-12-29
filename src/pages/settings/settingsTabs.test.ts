import { describe, expect, it } from 'vitest';
import { SETTINGS_TABS, firstErrorTab, settingsRedirect, tabOfField } from './settingsTabs';

describe('tabOfField', () => {
  it.each([
    ['clusterName', 'general'],
    ['links.grafana', 'general'],
    ['customLinks', 'general'],
    ['customLinks.0.url', 'general'],
    ['slurm.partitionsCardsMax', 'pages'],
    ['hosts.verdictColor', 'pages'],
    ['nodeMapStyle.preset', 'node-map'],
    ['overview.downRedPercent', 'pages'],
    ['maps.layout', 'pages'],
    ['operations.ageRedMin', 'operations'],
    ['kpis.cpuAllocated', 'data'],
    ['sources.prometheus', 'data'],
    ['somethingNew', 'general'],
  ])('%s is on %s', (field, tab) => {
    expect(tabOfField(field)).toBe(tab);
  });
});

describe('firstErrorTab', () => {
  it('gives the first tab, in tab order, that holds an error', () => {
    expect(firstErrorTab({ 'kpis.x': 'e', 'links.grafana': 'e' })).toBe('general');
    expect(firstErrorTab({ 'kpis.x': 'e', 'operations.ageRedMin': 'e' })).toBe('operations');
  });
  it('gives null without errors', () => {
    expect(firstErrorTab({})).toBeNull();
  });
});

describe('settingsRedirect', () => {
  it.each([
    ['?tab=preferences&range=1h', '', '/profile?tab=preferences&range=1h'],
    ['?tab=configuration', '#operations', '/settings?tab=operations'],
    ['?tab=configuration', '', '/settings?tab=general'],
    ['', '#links', '/settings?tab=general'],
    ['', '#node-map-style', '/settings?tab=node-map'],
    ['', '#time', null],
    ['?tab=pages', '#links', null],
    ['', '', null],
  ])('(%j, %j) gives %j', (search, hash, url) => {
    expect(settingsRedirect(search, hash)).toBe(url);
  });
});

describe('SETTINGS_TABS', () => {
  it('opens general by default', () => {
    expect(SETTINGS_TABS.of(null)).toBe('general');
    expect(SETTINGS_TABS.of('data')).toBe('data');
  });
});
