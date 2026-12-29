import { createContext, useContext } from 'react';
import { LAYER_STATES, stateLabel, type Layer } from './components/mapLayers';
import { DEFAULT_ALERT_RULES } from './data/hostOf';
import { matches, parseMatchers, readMatchers, type AlertMatcher } from './data/matchers';
import { barePrefix, DEFAULT_GROUP_PREFIXES } from './data/racks';
import { VERDICT_COLORS, type VerdictColor } from './data/verdict';
import {
  DEFAULT_NODE_MAP_STYLE,
  findings,
  validateNodeMapStyle,
  type NodeMapStyle,
} from './components/nodeMapStyle';

const PARTITIONS_LAYOUTS = ['auto', 'cards', 'table'] as const;
export type PartitionsLayoutSetting = (typeof PARTITIONS_LAYOUTS)[number];

export type KpiKey = 'cpuAllocated' | 'gpuAllocated' | 'clusterPower';

// The PromQL behind each Prometheus-backed tile of the Overview.
export const DEFAULT_KPI_EXPRESSIONS: Record<KpiKey, string> = {
  cpuAllocated: 'sum(slurm_cpus_alloc) / sum(slurm_cpus_total)',
  gpuAllocated: 'sum(slurm_gpus_alloc) / sum(slurm_gpus_total)',
  clusterPower: 'sum(ipmi_dcmi_power_consumption_watts)',
};

export const KPI_EXPRESSION_MAX_LENGTH = 1000;

// The thresholds of the Operations page.
export type OperationsConfig = {
  stormWindowMin: number;
  stormRackPercent: number;
  ageAmberMin: number;
  ageRedMin: number;
  noUpdateMin: number;
};

export const DEFAULT_OPERATIONS: OperationsConfig = {
  stormWindowMin: 5,
  stormRackPercent: 75,
  ageAmberMin: 30,
  ageRedMin: 120,
  noUpdateMin: 120,
};

// The whole numbers each key accepts. The amber age must also stay below the red one.
export const OPERATIONS_RANGES: Record<keyof OperationsConfig, { min: number; max: number }> = {
  stormWindowMin: { min: 1, max: 60 },
  stormRackPercent: { min: 50, max: 99 },
  ageAmberMin: { min: 1, max: 1440 },
  ageRedMin: { min: 2, max: 2880 },
  noUpdateMin: { min: 10, max: 2880 },
};

/** How the tiles of the Overview draw their charts, in the order of the cards that offer them. */
export const TILES_LOOKS = ['bars', 'rings', 'mixed', 'bars-compact', 'rings-compact'] as const;
export type TilesLook = (typeof TILES_LOOKS)[number];

/** How many rows "What needs someone" may start with. */
export const NEEDS_ROWS = [5, 10] as const;
export type NeedsRows = (typeof NEEDS_ROWS)[number];

/** When the Overview turns red for the nodes that are down, and how its first row starts. */
export type OverviewConfig = {
  /** The share of the nodes that are down, in percent, from which it does. */
  downRedPercent: number;
  /** Whether a whole rack down is enough. */
  downRedRack: boolean;
  /** The four that a person can change in their browser. */
  tilesLook: TilesLook;
  cpuGpuTile: boolean;
  /** Whether a critical alert that fires turns the tile of the alerts red. */
  alertsRed: boolean;
  needsRows: NeedsRows;
};

export const DEFAULT_OVERVIEW: OverviewConfig = {
  downRedPercent: 5,
  downRedRack: true,
  tilesLook: 'bars',
  cpuGpuTile: true,
  alertsRed: false,
  needsRows: 10,
};

export const DOWN_RED_RANGE = { min: 1, max: 100 };

const MAP_LAYOUTS = ['auto', 'hosts', 'marks', 'racks', 'bars'] as const;
export type MapLayoutSetting = (typeof MAP_LAYOUTS)[number];

/** How the map of the cluster starts, by its number of hosts. */
export type MapsConfig = {
  layout: MapLayoutSetting;
  /** The most hosts drawn as a tile each. 0: never. */
  hostsMax: number;
  /** The most hosts drawn as a mark each. */
  marksMax: number;
};

export const DEFAULT_MAPS: MapsConfig = { layout: 'auto', hostsMax: 60, marksMax: 1000 };

export const MAPS_RANGES: Record<'hostsMax' | 'marksMax', { min: number; max: number }> = {
  hostsMax: { min: 0, max: 200 },
  marksMax: { min: 100, max: 20000 },
};

/** How a site ships its logs to Loki: what every LogQL query of BBUI is written from. */
export type LogsConfig = {
  /** The matchers of every log query, without the braces. */
  selector: AlertMatcher[];
  /** The labels of a line. `group` is null on a site that has none for the function group. */
  labels: { host: string; unit: string; level: string; group: string | null };
  /** The uid of Loki in the site's Grafana. Null: no link opens a query there. */
  datasource: string | null;
};

export type CustomLink = { name: string; url: string; icon?: string; operatorsOnly?: boolean };

export const CUSTOM_LINKS_MAX = 20;
export const CUSTOM_LINK_NAME_MAX = 40;

// The only keys a custom link takes.
const CUSTOM_LINK_KEYS = ['name', 'url', 'icon', 'operatorsOnly'];

// A sidebar label: 1 to 40 characters once trimmed.
export const isCustomLinkName = (name: string): boolean => {
  const length = name.trim().length;
  return length >= 1 && length <= CUSTOM_LINK_NAME_MAX;
};

export type Config = {
  clusterName: string;
  // Null: not set. Whatever would lead there is absent.
  links: {
    grafana: string | null;
    explore: string | null;
    alertmanager: string | null;
    prometheus: string | null;
    thanos: string | null;
  };
  customLinks: CustomLink[];
  slurm: {
    partitionsLayout: PartitionsLayoutSetting;
    partitionsCardsMax: number;
    // The zone of the Slurm server, an IANA name: its reasons carry no zone. Null: the browser's.
    timeZone: string | null;
  };
  hosts: {
    verdictColor: VerdictColor;
    // The labels that name the host of an alert or a series, the first present first, before
    // `instance`; and how the name of its BMC is made, with `{host}` for the host's.
    labels: string[];
    bmcName: string;
    // What starts the name of the groups that are racks, and islands. A text or a list in
    // config.json, a list here; an empty one reads none.
    rackPrefix: string[];
    islandPrefix: string[];
  };
  kpis: Record<KpiKey, string>;
  // Which alert says that a host is down, and which ones BBUI leaves out (null: none). Text in
  // config.json, parsed here. `clusterWide` names the alerts that are about no host.
  alerts: { hostDown: AlertMatcher[]; ignore: AlertMatcher[] | null; clusterWide: string[] };
  logs: LogsConfig;
  overview: OverviewConfig;
  maps: MapsConfig;
  operations: OperationsConfig;
  nodeMapStyle: NodeMapStyle;
};

export type LoadedConfig = { config: Config; warning: string | null };

export const DEFAULT_CONFIG: Config = {
  clusterName: 'atlas',
  links: {
    grafana: 'http://mg1:3000/d/bb-node/node',
    explore: 'http://mg1:3000/explore',
    alertmanager: 'http://mg1:9093',
    prometheus: 'http://mg1:9090',
    // Thanos Query's web UI, on its default HTTP port.
    thanos: 'http://mg1:10902',
  },
  customLinks: [],
  slurm: { partitionsLayout: 'auto', partitionsCardsMax: 4, timeZone: null },
  hosts: {
    verdictColor: 'risk',
    labels: DEFAULT_ALERT_RULES.labels,
    bmcName: DEFAULT_ALERT_RULES.bmcName,
    rackPrefix: DEFAULT_GROUP_PREFIXES.rack,
    islandPrefix: DEFAULT_GROUP_PREFIXES.island,
  },
  kpis: DEFAULT_KPI_EXPRESSIONS,
  alerts: {
    hostDown: [{ name: 'alertname', op: '=', value: 'NodeDown' }],
    ignore: DEFAULT_ALERT_RULES.ignore,
    clusterWide: DEFAULT_ALERT_RULES.clusterWide,
  },
  logs: {
    selector: [{ name: 'job', op: '=', value: 'syslog' }],
    labels: { host: 'host', unit: 'app', level: 'level', group: null },
    datasource: 'loki',
  },
  overview: DEFAULT_OVERVIEW,
  maps: DEFAULT_MAPS,
  operations: DEFAULT_OPERATIONS,
  nodeMapStyle: DEFAULT_NODE_MAP_STYLE,
};

// A live site gets none of the demo's names and machines: a link to a machine it does not have
// would be worse than no link.
export const LIVE_DEFAULTS: Config = {
  ...DEFAULT_CONFIG,
  clusterName: 'Cluster',
  links: { grafana: null, explore: null, alertmanager: null, prometheus: null, thanos: null },
  logs: { ...DEFAULT_CONFIG.logs, datasource: null },
};

export const ConfigContext = createContext<LoadedConfig>({
  config: DEFAULT_CONFIG,
  warning: null,
});

export const useConfig = (): Config => useContext(ConfigContext).config;

export const useConfigWarning = (): string | null => useContext(ConfigContext).warning;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export const isHttpUrl = (value: unknown): value is string => {
  if (typeof value !== 'string') return false;
  try {
    const { protocol } = new URL(value);
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
};

const isLayoutSetting = (value: unknown): value is PartitionsLayoutSetting =>
  PARTITIONS_LAYOUTS.some((layout) => layout === value);

const isMapLayout = (value: unknown): value is MapLayoutSetting =>
  MAP_LAYOUTS.some((layout) => layout === value);

const isVerdictColor = (value: unknown): value is VerdictColor =>
  VERDICT_COLORS.some((color) => color === value);

// A positive integer, as a number or as a string of digits: the image template writes it
// as a JSON string.
const toPositiveInt = (value: unknown): number | null => {
  const n = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
  return typeof n === 'number' && Number.isInteger(n) && n > 0 ? n : null;
};

// A whole number in a range, as a number or as a string of digits (the template's way).
export const toIntInRange = (value: unknown, min: number, max: number): number | null => {
  const n = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
  return typeof n === 'number' && Number.isInteger(n) && n >= min && n <= max ? n : null;
};

// True or false, or the same as a string (the template's way).
const toBoolean = (value: unknown): boolean | null => {
  if (value === true || value === 'true') return true;
  return value === false || value === 'false' ? false : null;
};

// An expression: a string, trimmed, non-empty and at most 1000 characters. Null otherwise.
export const toExpression = (value: unknown): string | null => {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed !== '' && trimmed.length <= KPI_EXPRESSION_MAX_LENGTH ? trimmed : null;
};

// A list of strings that all match. Null otherwise.
const toStrings = (value: unknown, pattern: RegExp): string[] | null =>
  Array.isArray(value) && value.every((item) => typeof item === 'string' && pattern.test(item))
    ? value
    : null;

// A Prometheus label name, as the matchers take it.
const LABEL_NAME = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

const GROUP_PREFIX = /^[A-Za-z0-9_-]{1,40}$/;
const GROUP_PREFIXES_MAX = 8;

// The prefixes of a kind of group: one, or a list. Null for what is neither.
const toPrefixes = (value: unknown): string[] | null => {
  const list = toStrings(typeof value === 'string' ? [value] : value, GROUP_PREFIX);
  return list !== null && list.length <= GROUP_PREFIXES_MAX ? list : null;
};

/**
 * The matchers of a Loki selector, in braces or not. Null for what Loki refuses: one matcher at
 * least must be `=` or `=~` and not accept an empty value. A regex that the browser cannot read
 * matches nothing here, so it passes: Loki judges it, and says why it refuses it.
 */
function toSelector(value: unknown): AlertMatcher[] | null {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  const matchers = readMatchers(/^\{.*\}$/s.test(text) ? text.slice(1, -1) : text);
  const needsValue = (m: AlertMatcher) => (m.op === '=' || m.op === '=~') && !matches([m], {});
  return matchers !== null && matchers.some(needsValue) ? matchers : null;
}

const isTimeZone = (value: unknown): value is string => {
  if (typeof value !== 'string') return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
};

// The image's template writes a variable that is not set as an empty string: for the keys it
// holds, that is no value rather than a wrong one.
const isSet = (value: unknown): boolean => value !== undefined && value !== '';

// Keeps every valid field and falls back to the one of `base` for each invalid one.
export function validateConfig(parsed: unknown, base: Config = DEFAULT_CONFIG): LoadedConfig {
  if (!isRecord(parsed)) {
    return { config: base, warning: 'config.json is not a JSON object: using the defaults.' };
  }
  const problems: string[] = [];

  let clusterName = base.clusterName;
  if (isSet(parsed.clusterName)) {
    if (typeof parsed.clusterName === 'string' && parsed.clusterName.trim() !== '') {
      clusterName = parsed.clusterName;
    } else {
      problems.push('clusterName must be a non-empty string');
    }
  }

  const rawLinks = parsed.links ?? {};
  if (!isRecord(rawLinks)) {
    problems.push('links must be an object');
  }
  const links = { ...base.links };
  if (isRecord(rawLinks)) {
    for (const key of Object.keys(links) as (keyof Config['links'])[]) {
      const candidate = rawLinks[key];
      if (!isSet(candidate)) continue;
      if (isHttpUrl(candidate)) links[key] = candidate;
      else problems.push(`links.${key} must be an http(s) URL`);
    }
  }

  const customLinks: CustomLink[] = [];
  const leftOut: string[] = [];
  if (parsed.customLinks !== undefined) {
    if (!Array.isArray(parsed.customLinks)) {
      problems.push('customLinks must be a list');
    } else {
      const items: unknown[] = parsed.customLinks;
      items.slice(0, CUSTOM_LINKS_MAX).forEach((item, index) => {
        const at = `customLinks[${index}]`;
        if (!isRecord(item)) {
          leftOut.push(`${at} must be an object`);
          return;
        }
        const { name, url, icon, operatorsOnly } = item;
        // A key no field reads (a typo such as `operatorOnly`) drops the link: kept, it could show
        // to viewers a link meant for operators.
        const strangers = Object.keys(item).filter((key) => !CUSTOM_LINK_KEYS.includes(key));
        if (strangers.length > 0) {
          leftOut.push(`${at} has an unknown key: ${strangers.join(', ')}`);
        } else if (typeof name !== 'string' || !isCustomLinkName(name)) {
          leftOut.push(`${at}.name must be 1 to ${CUSTOM_LINK_NAME_MAX} characters`);
        } else if (!isHttpUrl(url)) {
          leftOut.push(`${at}.url must be an http(s) URL`);
        } else if (operatorsOnly !== undefined && typeof operatorsOnly !== 'boolean') {
          leftOut.push(`${at}.operatorsOnly must be true or false`);
        } else {
          customLinks.push({
            name: name.trim(),
            url,
            ...(typeof icon === 'string' && icon !== '' ? { icon } : {}),
            ...(typeof operatorsOnly === 'boolean' ? { operatorsOnly } : {}),
          });
        }
      });
      if (items.length > CUSTOM_LINKS_MAX) {
        leftOut.push(`customLinks has more than ${CUSTOM_LINKS_MAX} links: the rest are dropped`);
      }
    }
  }

  const rawSlurm = parsed.slurm ?? {};
  if (!isRecord(rawSlurm)) {
    problems.push('slurm must be an object');
  }
  const slurm = { ...base.slurm };
  if (isRecord(rawSlurm)) {
    if (isSet(rawSlurm.partitionsLayout)) {
      if (isLayoutSetting(rawSlurm.partitionsLayout))
        slurm.partitionsLayout = rawSlurm.partitionsLayout;
      else problems.push('slurm.partitionsLayout must be auto, cards or table');
    }
    if (isSet(rawSlurm.partitionsCardsMax)) {
      const max = toPositiveInt(rawSlurm.partitionsCardsMax);
      if (max !== null) slurm.partitionsCardsMax = max;
      else problems.push('slurm.partitionsCardsMax must be a positive integer');
    }
    const { timeZone } = rawSlurm;
    if (isSet(timeZone)) {
      if (timeZone === null || isTimeZone(timeZone)) slurm.timeZone = timeZone;
      else problems.push('slurm.timeZone must be a time zone, such as Europe/Paris');
    }
  }

  const rawHosts = parsed.hosts ?? {};
  if (!isRecord(rawHosts)) {
    problems.push('hosts must be an object');
  }
  const hosts = { ...base.hosts };
  if (isRecord(rawHosts)) {
    if (isSet(rawHosts.verdictColor)) {
      if (isVerdictColor(rawHosts.verdictColor)) hosts.verdictColor = rawHosts.verdictColor;
      else problems.push('hosts.verdictColor must be risk, amber or worst');
    }
    if (rawHosts.labels !== undefined) {
      const labels = toStrings(rawHosts.labels, LABEL_NAME);
      if (labels !== null) hosts.labels = labels;
      else {
        problems.push('hosts.labels must be a list of label names, such as ["host", "node"]');
      }
    }
    const { bmcName } = rawHosts;
    if (bmcName !== undefined) {
      // `hostOf` takes the port off `instance` only when the name before it has no colon.
      if (
        typeof bmcName === 'string' &&
        bmcName.split('{host}').length === 2 &&
        !bmcName.includes(':')
      ) {
        hosts.bmcName = bmcName;
      } else {
        problems.push('hosts.bmcName must hold {host} once and no colon, such as {host}-bmc');
      }
    }
    for (const key of ['rackPrefix', 'islandPrefix'] as const) {
      if (rawHosts[key] === undefined) continue;
      const prefixes = toPrefixes(rawHosts[key]);
      if (prefixes !== null) hosts[key] = prefixes;
      else {
        problems.push(
          `hosts.${key} must be the start of a group's name, 1 to 40 letters, digits, _ or -, or a list of ${GROUP_PREFIXES_MAX} at most`
        );
      }
    }
    // A group would be a rack and an island at once.
    const islands = new Set(hosts.islandPrefix.map(barePrefix));
    if (hosts.rackPrefix.some((prefix) => islands.has(barePrefix(prefix)))) {
      problems.push('hosts.rackPrefix and hosts.islandPrefix must not have a prefix in common');
      hosts.rackPrefix = base.hosts.rackPrefix;
      hosts.islandPrefix = base.hosts.islandPrefix;
    }
  }

  const rawKpis = parsed.kpis ?? {};
  if (!isRecord(rawKpis)) {
    problems.push('kpis must be an object');
  }
  const kpis = { ...base.kpis };
  if (isRecord(rawKpis)) {
    for (const key of Object.keys(kpis) as KpiKey[]) {
      if (rawKpis[key] === undefined) continue;
      const expression = toExpression(rawKpis[key]);
      if (expression !== null) kpis[key] = expression;
      else {
        problems.push(
          `kpis.${key} must be a non-empty string of at most ${KPI_EXPRESSION_MAX_LENGTH} characters`
        );
      }
    }
  }

  const rawAlerts = parsed.alerts ?? {};
  if (!isRecord(rawAlerts)) {
    problems.push('alerts must be an object');
  }
  const alerts = { ...base.alerts };
  if (isRecord(rawAlerts)) {
    for (const [key, example] of [
      ['hostDown', 'NodeDown'],
      ['ignore', 'Watchdog'],
    ] as const) {
      const text = rawAlerts[key];
      if (text === undefined) continue;
      const matchers = typeof text === 'string' ? parseMatchers(text) : null;
      if (matchers !== null) alerts[key] = matchers;
      else {
        problems.push(`alerts.${key} must be Prometheus matchers, such as alertname="${example}"`);
      }
    }
    if (rawAlerts.clusterWide !== undefined) {
      const names = toStrings(rawAlerts.clusterWide, /\S/);
      if (names !== null) alerts.clusterWide = names;
      else problems.push('alerts.clusterWide must be a list of alert names');
    }
  }

  const rawLogs = parsed.logs ?? {};
  if (!isRecord(rawLogs)) {
    problems.push('logs must be an object');
  }
  const rawLogLabels = (isRecord(rawLogs) ? rawLogs.labels : undefined) ?? {};
  if (!isRecord(rawLogLabels)) {
    problems.push('logs.labels must be an object');
  }
  const logs: LogsConfig = { ...base.logs, labels: { ...base.logs.labels } };
  if (isRecord(rawLogs)) {
    if (rawLogs.selector !== undefined) {
      const selector = toSelector(rawLogs.selector);
      if (selector !== null) logs.selector = selector;
      else {
        problems.push(
          'logs.selector must be a Loki selector that needs a value, such as {job="syslog"}'
        );
      }
    }
    // An empty one says that the site has none.
    const { datasource } = rawLogs;
    if (datasource === null) logs.datasource = null;
    else if (typeof datasource === 'string') logs.datasource = datasource.trim() || null;
    else if (datasource !== undefined) {
      problems.push('logs.datasource must be the uid of a data source of Grafana');
    }
  }
  if (isRecord(rawLogLabels)) {
    for (const key of Object.keys(logs.labels) as (keyof LogsConfig['labels'])[]) {
      const label = rawLogLabels[key];
      if (label === undefined) continue;
      if (typeof label === 'string' && LABEL_NAME.test(label)) logs.labels[key] = label;
      else if (key === 'group' && (label === null || label === '')) logs.labels.group = null;
      else problems.push(`logs.labels.${key} must be a label name, such as host`);
    }
  }

  const rawOverview = parsed.overview ?? {};
  if (!isRecord(rawOverview)) {
    problems.push('overview must be an object');
  }
  const overview = { ...base.overview };
  if (isRecord(rawOverview)) {
    const { downRedPercent, tilesLook, needsRows } = rawOverview;
    if (downRedPercent !== undefined) {
      const { min, max } = DOWN_RED_RANGE;
      const value = toIntInRange(downRedPercent, min, max);
      if (value !== null) overview.downRedPercent = value;
      else problems.push(`overview.downRedPercent must be a whole number from ${min} to ${max}`);
    }
    for (const key of ['downRedRack', 'cpuGpuTile', 'alertsRed'] as const) {
      if (rawOverview[key] === undefined) continue;
      const value = toBoolean(rawOverview[key]);
      if (value !== null) overview[key] = value;
      else problems.push(`overview.${key} must be true or false`);
    }
    if (tilesLook !== undefined) {
      const look = TILES_LOOKS.find((known) => known === tilesLook);
      if (look !== undefined) overview.tilesLook = look;
      else {
        problems.push(
          'overview.tilesLook must be bars, bars-compact, rings, rings-compact or mixed'
        );
      }
    }
    if (needsRows !== undefined) {
      const rows = NEEDS_ROWS.find((n) => n === needsRows || String(n) === needsRows);
      if (rows !== undefined) overview.needsRows = rows;
      else problems.push('overview.needsRows must be 5 or 10');
    }
  }

  const rawMaps = parsed.maps ?? {};
  if (!isRecord(rawMaps)) {
    problems.push('maps must be an object');
  }
  const maps = { ...base.maps };
  if (isRecord(rawMaps)) {
    if (rawMaps.layout !== undefined) {
      if (isMapLayout(rawMaps.layout)) maps.layout = rawMaps.layout;
      else problems.push('maps.layout must be auto, hosts, marks, racks or bars');
    }
    for (const key of ['hostsMax', 'marksMax'] as const) {
      if (rawMaps[key] === undefined) continue;
      const { min, max } = MAPS_RANGES[key];
      const value = toIntInRange(rawMaps[key], min, max);
      if (value !== null) maps[key] = value;
      else problems.push(`maps.${key} must be a whole number from ${min} to ${max}`);
    }
  }

  const rawOperations = parsed.operations ?? {};
  if (!isRecord(rawOperations)) {
    problems.push('operations must be an object');
  }
  const operations = { ...base.operations };
  if (isRecord(rawOperations)) {
    for (const key of Object.keys(operations) as (keyof OperationsConfig)[]) {
      if (rawOperations[key] === undefined) continue;
      const { min, max } = OPERATIONS_RANGES[key];
      const value = toIntInRange(rawOperations[key], min, max);
      if (value !== null) operations[key] = value;
      else problems.push(`operations.${key} must be a whole number from ${min} to ${max}`);
    }
    if (operations.ageAmberMin >= operations.ageRedMin) {
      problems.push('operations.ageAmberMin must be below operations.ageRedMin');
      operations.ageAmberMin = base.operations.ageAmberMin;
      operations.ageRedMin = base.operations.ageRedMin;
    }
  }

  // `nodeMapStyle` is checked by its own module. Its unknown layers and states come back in its
  // problems; the keys of the object itself are reported with the unknown keys below.
  const rawStyle = parsed.nodeMapStyle;
  let nodeMapStyle = base.nodeMapStyle;
  if (rawStyle !== undefined) {
    const checked = validateNodeMapStyle(
      isRecord(rawStyle) && !isSet(rawStyle.preset) ? { ...rawStyle, preset: undefined } : rawStyle
    );
    nodeMapStyle = checked.style;
    problems.push(...checked.problems.map((problem) => `nodeMapStyle: ${problem}`));
  }

  // Keys that no field reads, under the ten objects that have a fixed set. A typo there would
  // otherwise leave the default in place with no sign of it. A top-level key stays silent.
  const unknown = [
    ['links', rawLinks, links],
    ['slurm', rawSlurm, slurm],
    ['hosts', rawHosts, hosts],
    ['kpis', rawKpis, kpis],
    ['alerts', rawAlerts, alerts],
    ['logs', rawLogs, logs],
    ['logs.labels', rawLogLabels, logs.labels],
    ['overview', rawOverview, overview],
    ['maps', rawMaps, maps],
    ['operations', rawOperations, operations],
  ].flatMap(([name, raw, known]) =>
    isRecord(raw) && isRecord(known)
      ? Object.keys(raw)
          .filter((key) => !Object.hasOwn(known, key))
          .map((key) => `${String(name)}.${key}`)
      : []
  );

  if (isRecord(rawStyle)) {
    unknown.push(
      ...Object.keys(rawStyle)
        .filter((key) => key !== 'preset' && key !== 'states')
        .map((key) => `nodeMapStyle.${key}`)
    );
  }

  // A deployed style cannot be refused for drawing two states the same: it is drawn as written
  // and the banner names each pair.
  const identical = (Object.keys(LAYER_STATES) as Layer[]).flatMap((layer) =>
    findings(nodeMapStyle, layer)
      .filter((finding) => finding.identical)
      .map((finding) => {
        return `nodeMapStyle draws ${stateLabel(layer, finding.a)} and ${stateLabel(layer, finding.b)} the same.`;
      })
  );

  const sentences = [
    problems.length
      ? `config.json has invalid values (${problems.join('; ')}): the defaults are used for them.`
      : null,
    leftOut.length
      ? `${problems.length ? 'It also leaves' : 'config.json leaves'} custom links out (${leftOut.join('; ')}): they are not shown.`
      : null,
    unknown.length
      ? `${problems.length || leftOut.length ? 'It also has' : 'config.json has'} unknown keys (${unknown.join(', ')}): they are ignored.`
      : null,
    ...identical,
  ].filter((sentence) => sentence !== null);
  const warning = sentences.length ? sentences.join(' ') : null;
  return {
    config: {
      clusterName,
      links,
      customLinks,
      slurm,
      hosts,
      kpis,
      alerts,
      logs,
      overview,
      maps,
      operations,
      nodeMapStyle,
    },
    warning,
  };
}

// A 404, or a page that is not JSON (the Vite dev server answers unknown paths with
// index.html), means there is no config file: defaults, no warning. Anything else that
// goes wrong is reported. Never throws. The defaults are the mode's: a live site stays one, with
// or without a file that can be read.
export async function loadConfig(
  basePath = '/',
  mode: 'demo' | 'live' = 'demo'
): Promise<LoadedConfig> {
  const base = mode === 'live' ? LIVE_DEFAULTS : DEFAULT_CONFIG;
  const defaults = (warning: string | null): LoadedConfig => ({ config: base, warning });
  let response: Response;
  try {
    response = await fetch(`${basePath}config.json`);
  } catch {
    return defaults('config.json could not be fetched: using the defaults.');
  }
  if (response.status === 404) return defaults(null);
  if (!response.ok) {
    return defaults(`config.json answered HTTP ${response.status}: using the defaults.`);
  }
  if (!(response.headers.get('Content-Type') ?? '').includes('json')) return defaults(null);

  let parsed: unknown;
  try {
    parsed = await response.json();
  } catch {
    return defaults('config.json is not valid JSON: using the defaults.');
  }
  return validateConfig(parsed, base);
}
