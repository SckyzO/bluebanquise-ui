export const HOST_SECTIONS = [
  'overview',
  'probes',
  'metrics',
  'jobs',
  'journal',
  'logs',
  'console',
  'inventory',
] as const;

export type HostSection = (typeof HOST_SECTIONS)[number];

export const SECTION_LABELS: Record<HostSection, string> = {
  overview: 'Overview',
  probes: 'Probes',
  metrics: 'Metrics',
  jobs: 'Jobs',
  journal: 'Journal',
  logs: 'Logs',
  console: 'Console',
  inventory: 'Inventory',
};

/** The sub-pages: every section but the Overview, which is the host's own URL. */
const SUB_PAGES: readonly string[] = HOST_SECTIONS.filter((s) => s !== 'overview');

/**
 * The section of the URL's rest, the part after `/hosts/<name>`: none is the Overview, a sub-page's
 * id is itself. Anything else is no section, `overview` included: the Overview has no sub-page.
 */
export function sectionOf(rest: string | undefined): HostSection | null {
  if (rest === undefined || rest === '') return 'overview';
  return HOST_SECTIONS.find((s) => s === rest && SUB_PAGES.includes(s)) ?? null;
}

/**
 * The section an old `?tab=` link meant: anything unknown is the Overview. The Journal took the
 * Events tab's place, so `?tab=events` opens it.
 */
export function sectionOfTab(tab: string): HostSection {
  const wanted = tab === 'events' ? 'journal' : tab;
  return HOST_SECTIONS.find((s) => s === wanted) ?? 'overview';
}

/** The path of a section of a host: the Overview is the host's own. */
export function sectionPath(name: string, section: HostSection): string {
  return section === 'overview' ? `/hosts/${name}` : `/hosts/${name}/${section}`;
}

/** The path, then `?search` when there is any, then `#hash`. */
export function sectionHref(
  name: string,
  section: HostSection,
  params: URLSearchParams,
  hash?: string
): string {
  const search = params.toString();
  return `${sectionPath(name, section)}${search === '' ? '' : `?${search}`}${
    hash === undefined ? '' : `#${hash}`
  }`;
}

/**
 * Where an address that is not a section's canonical one goes, or null when it is. An old
 * `?tab=` link on the host's own URL goes to its section, and drops `tab`; an unknown segment
 * goes to the Overview. Every other parameter stays.
 */
export function redirectOf(
  name: string,
  rest: string | undefined,
  params: URLSearchParams
): { pathname: string; search: string } | null {
  const section = sectionOf(rest);
  if (section === null) {
    const search = params.toString();
    return { pathname: sectionPath(name, 'overview'), search: search === '' ? '' : `?${search}` };
  }
  const tab = params.get('tab');
  if (section !== 'overview' || tab === null) return null;
  const next = new URLSearchParams(params);
  next.delete('tab');
  const search = next.toString();
  return {
    pathname: sectionPath(name, sectionOfTab(tab)),
    search: search === '' ? '' : `?${search}`,
  };
}

/** The Topbar title: the host, then the section's label on a sub-page. */
export function sectionTitle(name: string, rest: string | undefined): string {
  const section = sectionOf(rest);
  return section === null || section === 'overview' ? name : `${name} · ${SECTION_LABELS[section]}`;
}
