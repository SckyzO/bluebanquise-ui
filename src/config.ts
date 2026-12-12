import { createContext, useContext } from 'react';

export type Config = {
  clusterName: string;
  links: {
    grafana: string;
    explore: string;
    alertmanager: string;
    prometheus: string;
    thanos: string;
  };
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
};

const CONFIG_URL = '/config.json';

export const ConfigContext = createContext<LoadedConfig>({
  config: DEFAULT_CONFIG,
  warning: null,
});

export const useConfig = (): Config => useContext(ConfigContext).config;

export const useConfigWarning = (): string | null => useContext(ConfigContext).warning;

const defaults = (warning: string | null): LoadedConfig => ({ config: DEFAULT_CONFIG, warning });

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isHttpUrl = (value: unknown): value is string => {
  if (typeof value !== 'string') return false;
  try {
    const { protocol } = new URL(value);
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
};

// Keeps every valid field and falls back to the default of each invalid one.
function validate(parsed: unknown): LoadedConfig {
  if (!isRecord(parsed)) return defaults('config.json is not a JSON object: using the defaults.');
  const problems: string[] = [];

  let clusterName = DEFAULT_CONFIG.clusterName;
  if (parsed.clusterName !== undefined) {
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
  const links = { ...DEFAULT_CONFIG.links };
  if (isRecord(rawLinks)) {
    for (const key of Object.keys(links) as (keyof Config['links'])[]) {
      const candidate = rawLinks[key];
      if (candidate === undefined) continue;
      if (isHttpUrl(candidate)) links[key] = candidate;
      else problems.push(`links.${key} must be an http(s) URL`);
    }
  }

  const warning = problems.length
    ? `config.json has invalid values (${problems.join('; ')}): the defaults are used for them.`
    : null;
  return { config: { clusterName, links }, warning };
}

// A 404, or a page that is not JSON (the Vite dev server answers unknown paths with
// index.html), means there is no config file: defaults, no warning. Anything else that
// goes wrong is reported. Never throws.
export async function loadConfig(): Promise<LoadedConfig> {
  let response: Response;
  try {
    response = await fetch(CONFIG_URL);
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
  return validate(parsed);
}
