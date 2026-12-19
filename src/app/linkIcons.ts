import {
  Activity,
  Bell,
  BookOpen,
  Calendar,
  ChartColumn,
  Clock,
  Cloud,
  Cpu,
  Database,
  ExternalLink,
  FileText,
  Folder,
  Gauge,
  GitBranch,
  Globe,
  HardDrive,
  LifeBuoy,
  Link,
  Mail,
  Map as MapIcon,
  MessageSquare,
  Network,
  Package,
  Search,
  Server,
  Shield,
  Terminal,
  Ticket,
  Users,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useState, type ComponentType } from 'react';

export type LinkIcon = ComponentType<{ className?: string }>;

export const DEFAULT_LINK_ICON = 'link';

/**
 * The icons a custom link offers first, keyed by lucide's names, as a config.json spells them.
 * `chart-column` is the icon the spec calls BarChart3, a lucide alias.
 */
export const LINK_ICONS: Record<string, LucideIcon> = {
  link: Link,
  'book-open': BookOpen,
  ticket: Ticket,
  'life-buoy': LifeBuoy,
  server: Server,
  database: Database,
  terminal: Terminal,
  'git-branch': GitBranch,
  'file-text': FileText,
  calendar: Calendar,
  cloud: Cloud,
  shield: Shield,
  wrench: Wrench,
  cpu: Cpu,
  'hard-drive': HardDrive,
  network: Network,
  activity: Activity,
  'chart-column': ChartColumn,
  bell: Bell,
  mail: Mail,
  'message-square': MessageSquare,
  users: Users,
  globe: Globe,
  folder: Folder,
  package: Package,
  gauge: Gauge,
  map: MapIcon,
  clock: Clock,
  search: Search,
  'external-link': ExternalLink,
};

// "chart-column" gives ChartColumn, as lucide names its components.
const toPascal = (name: string): string =>
  name
    .split('-')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join('');

// The full set, two ways. `icons`, for the picker's grid: one name per icon, lucide's own, not an
// alias. `names`, for reading a stored name: every name, aliases included, to its lucide name, so
// `bar-chart-3` (an alias) draws chart-column, as does a name lucide later turns into an alias.
// A module path of the glob gives a name, an alias's module gives the icon it stands for, and the
// icon's displayName is its own name in PascalCase. "arrow-down-01", an alias, and
// "arrow-down-0-1" both read ArrowDown01: the first in order is the lucide name.
type FullSet = { icons: Record<string, LinkIcon>; names: Map<string, string> };

const fullSetOf = (modules: Record<string, LinkIcon>[]): FullSet => {
  const named = modules
    .flatMap((icons) => Object.entries(icons))
    .map(([path, icon]) => [path.slice(path.lastIndexOf('/') + 1, -'.mjs'.length), icon] as const)
    .sort(([a], [b]) => (a < b ? -1 : 1));
  const nameOf = new Map<LinkIcon, string>();
  const icons: Record<string, LinkIcon> = {};
  for (const [name, icon] of named) {
    if (toPascal(name) !== icon.displayName || nameOf.has(icon)) continue;
    nameOf.set(icon, name);
    icons[name] = icon;
  }
  const names = new Map<string, string>();
  for (const [name, icon] of named) {
    const own = nameOf.get(icon);
    if (own !== undefined) names.set(name, own);
  }
  return { icons, names };
};

let fullSet: FullSet | undefined;
let pendingSet: Promise<FullSet> | undefined;
let pendingIcons: Promise<Record<string, LinkIcon>> | undefined;

const loadFullSet = (): Promise<FullSet> => {
  pendingSet ??= Promise.all([import('./lucideIcons.a-l'), import('./lucideIcons.m-z')]).then(
    (halves) => {
      fullSet = fullSetOf(halves.map((half) => half.default));
      return fullSet;
    },
    (error: unknown) => {
      pendingSet = undefined;
      throw error;
    }
  );
  return pendingSet;
};

/**
 * Every lucide icon, one name each, in two chunks of their own loaded on first call: the
 * picker's `loadMore`. The import runs once, however many pickers and sidebar items ask; a failed
 * one is tried again on the next call.
 */
export function loadAllIcons(): Promise<Record<string, LinkIcon>> {
  pendingIcons ??= loadFullSet().then(
    (set) => set.icons,
    (error: unknown) => {
      pendingIcons = undefined;
      throw error;
    }
  );
  return pendingIcons;
}

// The full set once loaded, when `needed`. A failed load leaves undefined, so the caller keeps its
// fallback; the next component to mount with such a name tries again.
function useFullSet(needed: boolean): FullSet | undefined {
  const [set, setSet] = useState(fullSet);
  const load = needed && set === undefined;
  useEffect(() => {
    if (!load) return;
    let live = true;
    loadFullSet().then(
      (loaded) => {
        if (live) setSet(loaded);
      },
      () => undefined
    );
    return () => {
      live = false;
    };
  }, [load]);
  return set;
}

const isShort = (name: string): boolean => Object.hasOwn(LINK_ICONS, name);

/**
 * The icon of a custom link. A short-list name draws at once. Any other name draws Link until
 * the full set arrives, then its icon, an alias's included; a name lucide does not have stays Link.
 */
export function useLinkIcon(name: string | undefined): LinkIcon {
  const short = name !== undefined && isShort(name) ? LINK_ICONS[name] : null;
  const set = useFullSet(name !== undefined && short === null);
  if (short) return short;
  const own = name === undefined ? undefined : set?.names.get(name);
  return own === undefined ? Link : (set?.icons[own] ?? Link);
}

/**
 * A stored icon name as the picker knows it: an alias becomes its lucide name once the full set
 * is loaded, so the picker shows and presses its icon. Any other name comes back as it is.
 */
export function useIconName(name: string): string {
  const set = useFullSet(name !== '' && !isShort(name));
  return set?.names.get(name) ?? name;
}
