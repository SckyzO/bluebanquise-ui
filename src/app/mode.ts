// The server writes four metas next to the base path: whether the page is the demo or a live site,
// which optional tools the site has set up, whether it runs the planned maintenances, and whether the
// demo opens on its login page. Not in config.json: a site may mount its own, and one that cannot be
// read must not turn a live site into the demo.
export type Mode = 'demo' | 'live';

export const OPTIONAL_TOOLS = ['loki', 'slurmrestd'] as const;
export type OptionalTool = (typeof OPTIONAL_TOOLS)[number];

const metaContent = (doc: Document, name: string): string =>
  doc.querySelector(`meta[name="${name}"]`)?.getAttribute('content') ?? '';

export function readMode(doc: Document): Mode {
  return metaContent(doc, 'bbui-mode') === 'live' ? 'live' : 'demo';
}

export function readTools(doc: Document): ReadonlySet<OptionalTool> {
  const listed = metaContent(doc, 'bbui-tools').split(' ');
  return new Set(OPTIONAL_TOOLS.filter((tool) => listed.includes(tool)));
}

/** Whether the server has its account on the packs: without it, it runs no plan and takes none. */
export const readPlans = (doc: Document): boolean => metaContent(doc, 'bbui-plans') === 'yes';

/** Whether the demo opens on its login page. */
export const readDemoLogin = (doc: Document): boolean =>
  metaContent(doc, 'bbui-demo-login') === 'yes';
