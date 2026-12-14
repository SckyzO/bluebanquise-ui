import { toExpression, validateConfig, type Config, type KpiKey } from '../config';

const STORAGE_KEY = 'bbui.config';

export type ConfigOverrides = {
  clusterName?: string;
  links?: Partial<Config['links']>;
  slurm?: Partial<Config['slurm']>;
  kpis?: Partial<Record<KpiKey, string>>;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

// The shape is checked field by field by `applyOverrides` (through `validateConfig`); here only
// the four sections are kept, so a stray key does not travel.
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
  if (isRecord(stored.slurm)) out.slurm = stored.slurm as ConfigOverrides['slurm'];
  if (isRecord(stored.kpis)) out.kpis = stored.kpis as ConfigOverrides['kpis'];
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

// An invalid override field falls back to the deployed value, not to the built-in default:
// the merged object is validated field by field, where each bad field is replaced by the
// deployed one.
export function applyOverrides(config: Config, o: ConfigOverrides): Config {
  const merged = {
    clusterName: o.clusterName ?? config.clusterName,
    links: { ...config.links, ...o.links },
    slurm: { ...config.slurm, ...o.slurm },
    kpis: { ...config.kpis, ...o.kpis },
  };
  const { config: valid } = validateConfig(merged);
  const links = { ...valid.links };
  for (const key of Object.keys(links) as (keyof Config['links'])[]) {
    if (merged.links[key] !== valid.links[key]) links[key] = config.links[key];
  }
  const kpis = { ...valid.kpis };
  for (const key of Object.keys(kpis) as KpiKey[]) {
    if (toExpression(merged.kpis[key]) === null) kpis[key] = config.kpis[key];
  }
  return {
    clusterName: merged.clusterName === valid.clusterName ? valid.clusterName : config.clusterName,
    links,
    slurm: {
      partitionsLayout:
        merged.slurm.partitionsLayout === valid.slurm.partitionsLayout
          ? valid.slurm.partitionsLayout
          : config.slurm.partitionsLayout,
      partitionsCardsMax:
        merged.slurm.partitionsCardsMax === valid.slurm.partitionsCardsMax
          ? valid.slurm.partitionsCardsMax
          : config.slurm.partitionsCardsMax,
    },
    kpis,
  };
}

// The same shape as docker/config.json.template, so the file drops into a deployment as is.
export function configFile(config: Config): string {
  return JSON.stringify(
    {
      clusterName: config.clusterName,
      links: config.links,
      slurm: {
        partitionsLayout: config.slurm.partitionsLayout,
        partitionsCardsMax: String(config.slurm.partitionsCardsMax),
      },
      kpis: config.kpis,
    },
    null,
    2
  );
}
