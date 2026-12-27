import {
  Briefcase,
  ChartLine,
  FileText,
  Gpu,
  History as HistoryIcon,
  IdCard,
  LayoutGrid,
  Shield,
  Terminal,
  type LucideIcon,
} from 'lucide-react';

export const HOST_SECTIONS = [
  'overview',
  'probes',
  'metrics',
  'gpus',
  'jobs',
  'journal',
  'logs',
  'console',
  'inventory',
] as const;

export type HostSection = (typeof HOST_SECTIONS)[number];

const SECTION_LABELS: Record<HostSection, string> = {
  overview: 'Overview',
  probes: 'Probes',
  metrics: 'Metrics',
  gpus: 'GPUs',
  jobs: 'Jobs',
  journal: 'Journal',
  logs: 'Logs',
  console: 'Console',
  inventory: 'Inventory',
};

/** Without a store, the Journal has the events of the packs alone, and their name. */
export const sectionLabel = (section: HostSection, store: boolean): string =>
  section === 'journal' && !store ? 'Events' : SECTION_LABELS[section];

/** The icon of each section, in the links row and before the title of its card. */
export const SECTION_ICONS: Record<HostSection, LucideIcon> = {
  overview: LayoutGrid,
  probes: Shield,
  metrics: ChartLine,
  gpus: Gpu,
  jobs: Briefcase,
  journal: HistoryIcon,
  logs: FileText,
  console: Terminal,
  inventory: IdCard,
};

/** The sub-pages: every section but the Overview, which is the host's own URL. */
const SUB_PAGES: readonly string[] = HOST_SECTIONS.filter((s) => s !== 'overview');

/**
 * The section of the URL's rest, the part after `/hosts/<name>`: none is the Overview, a sub-page's
 * id is itself, a trailing slash aside. Anything else is no section, `overview` included: the
 * Overview has no sub-page.
 */
export function sectionOf(rest: string | undefined): HostSection | null {
  const clean = rest?.replace(/\/+$/, '');
  if (clean === undefined || clean === '') return 'overview';
  return HOST_SECTIONS.find((s) => s === clean && SUB_PAGES.includes(s)) ?? null;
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

/** The path, then `?search` when there is any, without `tab`, then `#hash`. */
export function sectionHref(
  name: string,
  section: HostSection,
  params: URLSearchParams,
  hash?: string
): string {
  // `tab` is the old address's way to name a section: a link never carries it on.
  const kept = new URLSearchParams(params);
  kept.delete('tab');
  const search = kept.toString();
  return `${sectionPath(name, section)}${search === '' ? '' : `?${search}`}${
    hash === undefined ? '' : `#${hash}`
  }`;
}

/**
 * Where an address that is not a section's canonical one goes, or null when it is. An old
 * `?tab=` link on the host's own URL goes to its section, and drops `tab`; an unknown segment
 * goes to the Overview, and a trailing slash goes. Every other parameter stays. A `tab` left on a
 * sub-page is no redirect: its links drop it.
 */
export function redirectOf(
  name: string,
  rest: string | undefined,
  params: URLSearchParams
): { pathname: string; search: string } | null {
  const section = sectionOf(rest);
  const search = (p: URLSearchParams) => (p.toString() === '' ? '' : `?${p}`);
  if (section === null) return { pathname: sectionPath(name, 'overview'), search: search(params) };
  const tab = params.get('tab');
  if (section === 'overview' && tab !== null) {
    const next = new URLSearchParams(params);
    next.delete('tab');
    return { pathname: sectionPath(name, sectionOfTab(tab)), search: search(next) };
  }
  // The same section at its canonical address: no trailing slash.
  return rest !== undefined && /\/$/.test(rest)
    ? { pathname: sectionPath(name, section), search: search(params) }
    : null;
}

/** The Topbar title: the host, then the section's label on a sub-page. */
export function sectionTitle(name: string, rest: string | undefined, store: boolean): string {
  const section = sectionOf(rest);
  return section === null || section === 'overview'
    ? name
    : `${name} · ${sectionLabel(section, store)}`;
}
