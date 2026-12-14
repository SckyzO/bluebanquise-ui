// The simulated data sources of the demo's Settings page. They are not part of `Config`: they
// never reach config.json, and live apart under their own storage key.
const STORAGE_KEY = 'bbui.sources';

export type SourceKey =
  | 'prometheus'
  | 'alertmanager'
  | 'loki'
  | 'supervision'
  | 'operation'
  | 'slurm';

export const SOURCES: readonly { key: SourceKey; label: string; defaultUrl: string }[] = [
  { key: 'prometheus', label: 'Prometheus API', defaultUrl: 'http://mg1:9090' },
  { key: 'alertmanager', label: 'Alertmanager API', defaultUrl: 'http://mg1:9093' },
  { key: 'loki', label: 'Loki API', defaultUrl: 'http://mg1:3100' },
  { key: 'supervision', label: 'Supervision pack', defaultUrl: 'http://mg1/webui/supervision' },
  { key: 'operation', label: 'Operation pack', defaultUrl: 'http://mg1/webui/operation' },
  { key: 'slurm', label: 'Slurm (slurmrestd)', defaultUrl: 'http://mg1:6820' },
];

const isHttpUrl = (value: unknown): value is string => {
  if (typeof value !== 'string') return false;
  try {
    const { protocol } = new URL(value);
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
};

const defaults = (): Record<SourceKey, string> =>
  Object.fromEntries(SOURCES.map((s) => [s.key, s.defaultUrl])) as Record<SourceKey, string>;

export function loadSources(): Record<SourceKey, string> {
  const out = defaults();
  let stored: unknown;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === null) return out;
    stored = JSON.parse(raw);
  } catch {
    // Unreadable storage or corrupt JSON: start from the default URLs.
    return out;
  }
  if (typeof stored !== 'object' || stored === null || Array.isArray(stored)) return out;
  const record = stored as Record<string, unknown>;
  for (const { key } of SOURCES) {
    const candidate = record[key];
    if (isHttpUrl(candidate)) out[key] = candidate;
  }
  return out;
}

export function saveSources(sources: Record<SourceKey, string>): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(sources));
  } catch {
    // Blocked or full storage only costs the persistence; it must not break the UI.
  }
}
