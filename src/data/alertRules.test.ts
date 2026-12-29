import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, validateConfig } from '../config';
import { alertRulesOf } from './alertRules';
import { DEFAULT_ALERT_RULES } from './hostOf';
import { DEFAULT_GROUP_PREFIXES } from './racks';

const DEFAULTS = {
  ...DEFAULT_ALERT_RULES,
  rackPrefix: DEFAULT_GROUP_PREFIXES.rack,
  islandPrefix: DEFAULT_GROUP_PREFIXES.island,
};

describe('alertRulesOf', () => {
  it('reads what the site says of its hosts and its alerts', () => {
    const text = JSON.stringify({
      hosts: { labels: ['nodename'], bmcName: 'bmc-{host}', rackPrefix: 'bay' },
      alerts: { ignore: 'alertname="Watchdog"', clusterWide: ['ClusterDown'] },
    });
    expect(alertRulesOf(text)).toEqual({
      rules: {
        labels: ['nodename'],
        bmcName: 'bmc-{host}',
        rackPrefix: ['bay'],
        islandPrefix: ['island', 'iceberg'],
        ignore: [{ name: 'alertname', op: '=', value: 'Watchdog' }],
        clusterWide: ['ClusterDown'],
      },
      problems: [],
    });
  });

  it('gives the defaults for a file that says nothing', () => {
    expect(alertRulesOf('{}')).toEqual({ rules: DEFAULTS, problems: [] });
  });

  it.each([
    ['{', 'config.json is not valid JSON'],
    ['[]', 'config.json is not a JSON object'],
  ])('gives the defaults and the problem for %s', (text, problem) => {
    expect(alertRulesOf(text)).toEqual({ rules: DEFAULTS, problems: [problem] });
  });

  it.each([
    { hosts: { bmcName: 'bmc' } },
    { hosts: 'c017', alerts: [] },
    { hosts: { labels: 'host', rackPrefix: 'cell', islandPrefix: 'cell' } },
    { alerts: { ignore: 'nope', clusterWide: 'ClusterDown', hostDown: '' } },
  ])('keeps the default of what is wrong, with the sentence of the pages: %j', (raw) => {
    const { rules, problems } = alertRulesOf(JSON.stringify(raw));
    expect(rules).toEqual(DEFAULTS);
    expect(problems.length).toBeGreaterThan(0);
    expect(validateConfig(raw)).toEqual({
      config: DEFAULT_CONFIG,
      warning: `config.json has invalid values (${problems.join('; ')}): the defaults are used for them.`,
    });
  });
});
