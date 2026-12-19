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
  Map,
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
  map: Map,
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

// One name per icon: lucide's own, not an alias. A module path of the glob gives a name, an alias's
// module gives the icon it stands for, and the icon's displayName is its own name in PascalCase.
// "arrow-down-01", an alias, and "arrow-down-0-1" both read ArrowDown01: the first in order stays.
const byName = (modules: Record<string, LinkIcon>[]): Record<string, LinkIcon> => {
  const named = modules
    .flatMap((icons) => Object.entries(icons))
    .map(([path, icon]) => [path.slice(path.lastIndexOf('/') + 1, -'.mjs'.length), icon] as const)
    .filter(([name, icon]) => toPascal(name) === icon.displayName)
    .sort(([a], [b]) => (a < b ? -1 : 1));
  const seen = new Set<LinkIcon>();
  const icons: Record<string, LinkIcon> = {};
  for (const [name, icon] of named) {
    if (seen.has(icon)) continue;
    seen.add(icon);
    icons[name] = icon;
  }
  return icons;
};

let allIcons: Record<string, LinkIcon> | undefined;
let pending: Promise<Record<string, LinkIcon>> | undefined;

/**
 * Every lucide icon, in two chunks of their own loaded on first call. The import runs once,
 * however many pickers and sidebar items ask; a failed one is tried again on the next call.
 */
export function loadAllIcons(): Promise<Record<string, LinkIcon>> {
  pending ??= Promise.all([import('./lucideIcons.a-l'), import('./lucideIcons.m-z')]).then(
    (halves) => {
      allIcons = byName(halves.map((half) => half.default));
      return allIcons;
    },
    (error: unknown) => {
      pending = undefined;
      throw error;
    }
  );
  return pending;
}

/**
 * The icon of a custom link. A short-list name draws at once. Any other name draws Link until
 * the full set arrives, then its icon; a name lucide does not have stays Link.
 */
export function useLinkIcon(name: string | undefined): LinkIcon {
  const short = name !== undefined && Object.hasOwn(LINK_ICONS, name) ? LINK_ICONS[name] : null;
  const [all, setAll] = useState(allIcons);
  const needsAll = name !== undefined && short === null && all === undefined;
  useEffect(() => {
    if (!needsAll) return;
    let live = true;
    // A failed load leaves Link, the icon of a link with no icon: the sidebar still works, and
    // the next item to mount with such a name tries again.
    loadAllIcons().then(
      (icons) => {
        if (live) setAll(icons);
      },
      () => undefined
    );
    return () => {
      live = false;
    };
  }, [needsAll]);
  if (short) return short;
  return (name !== undefined && all && Object.hasOwn(all, name) ? all[name] : undefined) ?? Link;
}
