import { validateNodeMapStyle, type NodeMapStyle } from '../components/nodeMapStyle';
import {
  toExpression,
  validateConfig,
  type Config,
  type CustomLink,
  KPI_KEYS,
  type KpiKey,
  type MapsConfig,
  type OperationsConfig,
  type OverviewConfig,
} from '../config';
import { selectorText } from '../data/logql';
import { formatMatchers } from '../data/matchers';

const STORAGE_KEY = 'bbui.config';

export type ConfigOverrides = {
  clusterName?: string;
  links?: Partial<Config['links']>;
  customLinks?: CustomLink[];
  slurm?: Partial<Omit<Config['slurm'], 'timeZone'>>;
  hosts?: Partial<Pick<Config['hosts'], 'verdictColor'>>;
  kpis?: Partial<Record<KpiKey, string>>;
  alerts?: Partial<Pick<Config['alerts'], 'groupBy'>>;
  // The form of each widget on its own: one that is not there follows the deployed one.
  overview?: Partial<Omit<OverviewConfig, 'forms'>> & { forms?: Partial<OverviewConfig['forms']> };
  maps?: Partial<MapsConfig>;
  operations?: Partial<OperationsConfig>;
  // The whole style the admin saved, preset and edits: it replaces the deployed one.
  nodeMapStyle?: NodeMapStyle;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

// The shape is checked field by field by `applyOverrides` (through `validateConfig`); here only
// the known sections are kept, so a stray key does not travel.
export function loadOverrides(): ConfigOverrides {
  let stored: unknown;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === null) return {};
    stored = JSON.parse(raw);
  } catch {
    return {};
  }
  if (!isRecord(stored)) return {};
  const out: ConfigOverrides = {};
  if (typeof stored.clusterName === 'string') out.clusterName = stored.clusterName;
  if (isRecord(stored.links)) out.links = stored.links as ConfigOverrides['links'];
  if (Array.isArray(stored.customLinks)) out.customLinks = stored.customLinks as CustomLink[];
  if (isRecord(stored.slurm)) out.slurm = stored.slurm as ConfigOverrides['slurm'];
  if (isRecord(stored.hosts)) out.hosts = stored.hosts as ConfigOverrides['hosts'];
  if (isRecord(stored.kpis)) out.kpis = stored.kpis as ConfigOverrides['kpis'];
  if (isRecord(stored.alerts)) out.alerts = stored.alerts as ConfigOverrides['alerts'];
  if (isRecord(stored.overview)) out.overview = stored.overview as ConfigOverrides['overview'];
  if (isRecord(stored.maps)) out.maps = stored.maps as ConfigOverrides['maps'];
  if (isRecord(stored.operations)) {
    out.operations = stored.operations as ConfigOverrides['operations'];
  }
  if (isRecord(stored.nodeMapStyle)) {
    out.nodeMapStyle = stored.nodeMapStyle as ConfigOverrides['nodeMapStyle'];
  }
  return out;
}

export function saveOverrides(o: ConfigOverrides): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(o));
  } catch {
    // Blocked or full storage only costs the persistence; it must not break the UI.
  }
}

export function clearOverrides(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Same as above.
  }
}

// An invalid override field falls back to the deployed value: the merged object is validated field
// by field over the deployed config, and a field that validation changed takes the deployed one.
export function applyOverrides(config: Config, o: ConfigOverrides): Config {
  const merged = {
    clusterName: o.clusterName ?? config.clusterName,
    links: { ...config.links, ...o.links },
    customLinks: o.customLinks ?? config.customLinks,
    slurm: { ...config.slurm, ...o.slurm },
    hosts: { ...config.hosts, ...o.hosts },
    kpis: { ...config.kpis, ...o.kpis },
    // The others are matchers here, and text in what is validated.
    alerts: { groupBy: o.alerts?.groupBy ?? config.alerts.groupBy },
    overview: { ...config.overview, ...o.overview },
    maps: { ...config.maps, ...o.maps },
    operations: { ...config.operations, ...o.operations },
  };
  // Over the deployed config, not the built-in one: no default of the demo can come in.
  const { config: valid } = validateConfig(merged, config);
  const links = { ...valid.links };
  for (const key of Object.keys(links) as (keyof Config['links'])[]) {
    // A null one is the admin's own choice: no link, over the deployed one.
    if (merged.links[key] === null) links[key] = null;
    else if (merged.links[key] !== valid.links[key]) links[key] = config.links[key];
  }
  // A list with any item dropped is not trusted in part: the deployed list stays whole.
  const customLinks =
    valid.customLinks.length === merged.customLinks.length ? valid.customLinks : config.customLinks;
  const kpis = { ...valid.kpis };
  for (const key of KPI_KEYS) {
    if (toExpression(merged.kpis[key]) === null) kpis[key] = config.kpis[key];
  }
  const operations = { ...valid.operations };
  for (const key of Object.keys(operations) as (keyof OperationsConfig)[]) {
    if (merged.operations[key] !== valid.operations[key]) operations[key] = config.operations[key];
  }
  // An amber age at or above the red one, once each has fallen back on its own: the deployed pair
  // is what stays.
  if (operations.ageAmberMin >= operations.ageRedMin) {
    operations.ageAmberMin = config.operations.ageAmberMin;
    operations.ageRedMin = config.operations.ageRedMin;
  }
  return {
    clusterName: merged.clusterName === valid.clusterName ? valid.clusterName : config.clusterName,
    links,
    customLinks,
    // Settings has no field for it.
    wikiUrl: config.wikiUrl,
    slurm: {
      partitionsLayout:
        merged.slurm.partitionsLayout === valid.slurm.partitionsLayout
          ? valid.slurm.partitionsLayout
          : config.slurm.partitionsLayout,
      partitionsCardsMax:
        merged.slurm.partitionsCardsMax === valid.slurm.partitionsCardsMax
          ? valid.slurm.partitionsCardsMax
          : config.slurm.partitionsCardsMax,
      outOfProduction:
        merged.slurm.outOfProduction === valid.slurm.outOfProduction
          ? valid.slurm.outOfProduction
          : config.slurm.outOfProduction,
      nodesLayout:
        merged.slurm.nodesLayout === valid.slurm.nodesLayout
          ? valid.slurm.nodesLayout
          : config.slurm.nodesLayout,
      // Settings has no field for it.
      timeZone: config.slurm.timeZone,
    },
    hosts: {
      verdictColor:
        merged.hosts.verdictColor === valid.hosts.verdictColor
          ? valid.hosts.verdictColor
          : config.hosts.verdictColor,
      // Settings has no field for these, nor for the other alert rules and the logs.
      labels: config.hosts.labels,
      bmcName: config.hosts.bmcName,
      rackPrefix: config.hosts.rackPrefix,
      islandPrefix: config.hosts.islandPrefix,
    },
    kpis,
    // An invalid value has already taken the deployed one, which was the base.
    alerts: { ...config.alerts, groupBy: valid.alerts.groupBy },
    logs: config.logs,
    // As for `groupBy`.
    overview: valid.overview,
    maps: valid.maps,
    operations,
    // Not merged state by state: what the admin saved is what everyone sees. A part that is
    // wrong takes the preset's, as for a deployed style.
    nodeMapStyle: isRecord(o.nodeMapStyle)
      ? validateNodeMapStyle(o.nodeMapStyle).style
      : config.nodeMapStyle,
  };
}

// The shape of docker/config.json.template, plus the keys it leaves out (`customLinks`, `kpis`,
// `alerts`, `logs`, `overview`, `maps`, `operations`, four of `hosts` and three of `slurm`): the file
// drops into a deployment as is. A link that is not set is empty there, as the template writes it.
export function configFile(config: Config): string {
  return JSON.stringify(
    {
      clusterName: config.clusterName,
      links: Object.fromEntries(Object.entries(config.links).map(([key, url]) => [key, url ?? ''])),
      customLinks: config.customLinks,
      wikiUrl: config.wikiUrl ?? 'none',
      slurm: {
        partitionsLayout: config.slurm.partitionsLayout,
        partitionsCardsMax: String(config.slurm.partitionsCardsMax),
        timeZone: config.slurm.timeZone,
        outOfProduction: config.slurm.outOfProduction,
        nodesLayout: config.slurm.nodesLayout,
      },
      hosts: config.hosts,
      kpis: config.kpis,
      alerts: {
        hostDown: formatMatchers(config.alerts.hostDown),
        // Matchers cannot say "none": the key is left out.
        ...(config.alerts.ignore !== null && { ignore: formatMatchers(config.alerts.ignore) }),
        clusterWide: config.alerts.clusterWide,
        groupBy: config.alerts.groupBy,
      },
      logs: { ...config.logs, selector: selectorText(config.logs) },
      overview: config.overview,
      maps: config.maps,
      operations: config.operations,
      nodeMapStyle: config.nodeMapStyle,
    },
    null,
    2
  );
}
