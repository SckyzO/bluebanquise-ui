export const TEMPLATE_PATH = '/etc/bluebanquise-ui/config.json.template';
// Where the nginx image read the template, kept so a mount written for it still works.
export const LEGACY_TEMPLATE_PATH = '/etc/nginx/templates/config.json.template';

/**
 * What the demo shows for a variable that is not set. A live site gets none of it: a link to a
 * machine it does not have would be worse than no link.
 */
const DEMO_ENV: Readonly<Record<string, string>> = {
  BBUI_CLUSTER_NAME: 'atlas',
  BBUI_GRAFANA_URL: 'http://mg1:3000/d/bb-node/node',
  BBUI_EXPLORE_URL: 'http://mg1:3000/explore',
  BBUI_ALERTMANAGER_URL: 'http://mg1:9093',
  BBUI_PROMETHEUS_URL: 'http://mg1:9090',
  BBUI_THANOS_URL: 'http://mg1:10902',
  BBUI_SLURM_PARTITIONS_LAYOUT: 'auto',
  BBUI_SLURM_PARTITIONS_CARDS_MAX: '4',
  BBUI_HOST_VERDICT_COLOR: 'risk',
  BBUI_NODE_MAP_PRESET: 'bluebanquise',
  // Empty: the wiki of BBUI, whose address the browser has.
  BBUI_WIKI_URL: '',
};

/** The variables a template is rendered with. In live mode, one of `DEMO_ENV` not set is empty. */
export function configEnv(mode: 'demo' | 'live', env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  if (mode === 'demo') return { ...DEMO_ENV, ...env };
  const empty = Object.fromEntries(Object.keys(DEMO_ENV).map((name) => [name, '']));
  return { ...empty, ...env };
}

const REFERENCE = /\$(?:\{([A-Za-z_][A-Za-z0-9_]*)\}|([A-Za-z_][A-Za-z0-9_]*))/g;

// nginx rendered the template with envsubst on the BBUI_* variables only: any other
// reference, and any BBUI_* one that is not defined, stays as written. One pass, so a
// value that looks like a reference is not expanded again.
export function renderTemplate(template: string, env: NodeJS.ProcessEnv): string {
  return template.replace(REFERENCE, (match, braced?: string, bare?: string) => {
    const name = braced ?? bare;
    const value = name?.startsWith('BBUI_') ? env[name] : undefined;
    return value ?? match;
  });
}

export function chooseTemplate(
  paths: { mounted: string; legacy: string; builtIn: string },
  exists: (path: string) => boolean
): { path: string; legacy: boolean } {
  if (exists(paths.mounted)) return { path: paths.mounted, legacy: false };
  if (exists(paths.legacy)) return { path: paths.legacy, legacy: true };
  return { path: paths.builtIn, legacy: false };
}
