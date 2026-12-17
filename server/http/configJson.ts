export const TEMPLATE_PATH = '/etc/bluebanquise-ui/config.json.template';
// Where the nginx image read the template, kept so a mount written for it still works.
export const LEGACY_TEMPLATE_PATH = '/etc/nginx/templates/config.json.template';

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
  exists: (path: string) => boolean,
): { path: string; legacy: boolean } {
  if (exists(paths.mounted)) return { path: paths.mounted, legacy: false };
  if (exists(paths.legacy)) return { path: paths.legacy, legacy: true };
  return { path: paths.builtIn, legacy: false };
}
