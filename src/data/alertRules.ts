// What a `config.json` says of the hosts and of the alerts, without React: the pages read it with
// the rest of the file (src/config.ts), and the server alone, for its worker.
import type { Config } from '../config';
import { DEFAULT_ALERT_RULES, type AlertRules } from './hostOf';
import { parseMatchers } from './matchers';
import { barePrefix, DEFAULT_GROUP_PREFIXES } from './racks';

/** How the hosts, their BMCs, their racks and their islands are named. */
export type HostNaming = Omit<Config['hosts'], 'verdictColor'>;
/** All that the worker reads of the file. */
export type SiteRules = AlertRules & HostNaming;

const { labels, bmcName, ignore, clusterWide } = DEFAULT_ALERT_RULES;

export const DEFAULT_HOST_RULES: HostNaming = {
  labels,
  bmcName,
  rackPrefix: DEFAULT_GROUP_PREFIXES.rack,
  islandPrefix: DEFAULT_GROUP_PREFIXES.island,
};

/** What groups the alerts of the Alerts page. */
export const ALERTS_GROUP_BY = ['name', 'cause'] as const;

export const DEFAULT_ALERTS: Config['alerts'] = {
  hostDown: [{ name: 'alertname', op: '=', value: 'NodeDown' }],
  ignore,
  clusterWide,
  groupBy: 'name',
};

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

// A list of strings that all match. Null otherwise.
const toStrings = (value: unknown, pattern: RegExp): string[] | null =>
  Array.isArray(value) && value.every((item) => typeof item === 'string' && pattern.test(item))
    ? value
    : null;

/** A Prometheus label name, as the matchers take it. */
export const LABEL_NAME = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

const GROUP_PREFIX = /^[A-Za-z0-9_-]{1,40}$/;
const GROUP_PREFIXES_MAX = 8;

// The prefixes of a kind of group: one, or a list. Null for what is neither.
const toPrefixes = (value: unknown): string[] | null => {
  const list = toStrings(typeof value === 'string' ? [value] : value, GROUP_PREFIX);
  return list !== null && list.length <= GROUP_PREFIXES_MAX ? list : null;
};

/**
 * The `hosts` of the file, as parsed, but for the color of a verdict. A key that is wrong keeps its
 * value in `base`, and has a line in `problems`.
 */
export function readHostRules(
  raw: unknown,
  base: HostNaming
): { rules: HostNaming; problems: string[] } {
  const rules: HostNaming = {
    labels: base.labels,
    bmcName: base.bmcName,
    rackPrefix: base.rackPrefix,
    islandPrefix: base.islandPrefix,
  };
  if (!isRecord(raw)) return { rules, problems: ['hosts must be an object'] };
  const problems: string[] = [];
  if (raw.labels !== undefined) {
    const labels = toStrings(raw.labels, LABEL_NAME);
    if (labels !== null) rules.labels = labels;
    else problems.push('hosts.labels must be a list of label names, such as ["host", "node"]');
  }
  const { bmcName } = raw;
  if (bmcName !== undefined) {
    // `hostOf` takes the port off `instance` only when the name before it has no colon.
    if (
      typeof bmcName === 'string' &&
      bmcName.split('{host}').length === 2 &&
      !bmcName.includes(':')
    ) {
      rules.bmcName = bmcName;
    } else {
      problems.push('hosts.bmcName must hold {host} once and no colon, such as {host}-bmc');
    }
  }
  for (const key of ['rackPrefix', 'islandPrefix'] as const) {
    if (raw[key] === undefined) continue;
    const prefixes = toPrefixes(raw[key]);
    if (prefixes !== null) rules[key] = prefixes;
    else {
      problems.push(
        `hosts.${key} must be the start of a group's name, 1 to 40 letters, digits, _ or -, or a list of ${GROUP_PREFIXES_MAX} at most`
      );
    }
  }
  // A group would be a rack and an island at once.
  const islands = new Set(rules.islandPrefix.map(barePrefix));
  if (rules.rackPrefix.some((prefix) => islands.has(barePrefix(prefix)))) {
    problems.push('hosts.rackPrefix and hosts.islandPrefix must not have a prefix in common');
    rules.rackPrefix = base.rackPrefix;
    rules.islandPrefix = base.islandPrefix;
  }
  return { rules, problems };
}

/** The `alerts` of the file, in the same way. */
export function readAlerts(
  raw: unknown,
  base: Config['alerts']
): { alerts: Config['alerts']; problems: string[] } {
  const alerts = { ...base };
  if (!isRecord(raw)) return { alerts, problems: ['alerts must be an object'] };
  const problems: string[] = [];
  for (const [key, example] of [
    ['hostDown', 'NodeDown'],
    ['ignore', 'Watchdog'],
  ] as const) {
    const text = raw[key];
    if (text === undefined) continue;
    const matchers = typeof text === 'string' ? parseMatchers(text) : null;
    if (matchers !== null) alerts[key] = matchers;
    else {
      problems.push(`alerts.${key} must be Prometheus matchers, such as alertname="${example}"`);
    }
  }
  if (raw.clusterWide !== undefined) {
    const names = toStrings(raw.clusterWide, /\S/);
    if (names !== null) alerts.clusterWide = names;
    else problems.push('alerts.clusterWide must be a list of alert names');
  }
  if (raw.groupBy !== undefined) {
    const groupBy = ALERTS_GROUP_BY.find((by) => by === raw.groupBy);
    if (groupBy !== undefined) alerts.groupBy = groupBy;
    else problems.push('alerts.groupBy must be name or cause');
  }
  return { alerts, problems };
}

/** The rules of the text of a `config.json`: the defaults for what is absent, wrong or not JSON. */
export function alertRulesOf(text: string): { rules: SiteRules; problems: string[] } {
  let parsed: unknown = {};
  const problems: string[] = [];
  try {
    parsed = JSON.parse(text);
  } catch {
    problems.push('config.json is not valid JSON');
  }
  if (!isRecord(parsed)) {
    problems.push('config.json is not a JSON object');
    parsed = {};
  }
  const { hosts, alerts } = parsed as Record<string, unknown>;
  const naming = readHostRules(hosts ?? {}, DEFAULT_HOST_RULES);
  const read = readAlerts(alerts ?? {}, DEFAULT_ALERTS);
  return {
    rules: {
      ...naming.rules,
      ignore: read.alerts.ignore,
      clusterWide: read.alerts.clusterWide,
    },
    problems: [...problems, ...naming.problems, ...read.problems],
  };
}
